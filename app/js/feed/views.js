/**
 * View counting.
 *
 * Every card showed `0` because nothing ever counted. Two jobs here: report
 * what was seen, and keep the number on screen agreeing with everybody else's.
 *
 * THE SERVER OWNS THE NUMBER.
 *
 * The browser reports WHICH cards were seen and never how many views a card
 * has. If each device kept its own tally, two students looking at the same
 * listing would see different figures and the number would mean nothing. So
 * this module sends ids and reads counts back; the arithmetic is one UPDATE in
 * Postgres. See `0010_view_counts.sql` for why that is a function rather than
 * an RLS policy.
 *
 * NOBODY HAS TO BE SIGNED IN. Most marketplace traffic is anonymous and a view
 * count that only counts logged-in users would undercount badly, so the
 * endpoint is granted to the anonymous role.
 *
 * BATCHED, BECAUSE OF THE CONNECTION AND NOT THE BYTES.
 *
 * A card entering view fires nothing on its own. Ids collect and flush together
 * a couple of seconds later. On a 500 KB/s link with 300 ms of latency, six
 * separate requests while someone flicks past six cards is six round trips
 * competing with the video segments that are the actual point of the screen.
 *
 * A FLICK IS NOT A VIEW. A card has to be on screen for `DWELL_MS` before it
 * counts, so scrolling past at speed does not inflate everything it passed.
 */

import { rpc } from '../core/supabase.js';

const DWELL_MS = 1200;      // how long a card must be visible to count
const FLUSH_MS = 2500;      // how long ids collect before being sent
const MAX_BATCH = 40;       // matches the cap enforced inside bump_views()

/** Listing ids seen this session, so one visit counts a card once. */
const counted = new Set();

/** Ids waiting to be sent. */
let pending = new Set();
let flushTimer = null;

/** id -> the tile currently showing it, so counts can be repainted in place. */
const onScreen = new Map();

/* ------------------------------------------------------------- sending -- */

async function flush() {
  flushTimer = null;
  if (!pending.size) return;

  const ids = [...pending].slice(0, MAX_BATCH);
  pending = new Set([...pending].slice(MAX_BATCH));

  try {
    await rpc('bump_views', { p_ids: ids });
    // Reflect it immediately for the person who caused it. The periodic
    // refresh below will replace this with the real figure shortly.
    for (const id of ids) paint(id, +1);
  } catch {
    /* A view that fails to record is not worth telling anyone about, and
       must never interrupt browsing. The ids are deliberately NOT put back:
       retrying a counter forever is how one flaky connection turns into a
       thousand duplicated views. */
  }

  if (pending.size) schedule();
}

function schedule() {
  if (flushTimer) return;
  flushTimer = setTimeout(flush, FLUSH_MS);
}

/* Anything still waiting when the page goes away should still count. */
addEventListener('visibilitychange', () => {
  if (document.hidden && pending.size) flush();
});
addEventListener('pagehide', () => { if (pending.size) flush(); });

/* ------------------------------------------------------------ painting -- */

/** Compact counts — 1.2k rather than 1243, which will not fit on a card. */
function short(n) {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 1000) return String(n);
  return (n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '') + 'k';
}

function paint(id, deltaOrValue, absolute = false) {
  const tile = onScreen.get(id);
  const node = tile?.querySelector('.gtile-views');
  if (!node) return;

  const listing = tile._listing;
  if (!listing) return;

  listing.viewCount = absolute
    ? deltaOrValue
    : (listing.viewCount ?? 0) + deltaOrValue;

  // The eye icon is the first child and must survive the update.
  const text = node.lastChild;
  if (text && text.nodeType === Node.TEXT_NODE) {
    text.nodeValue = short(listing.viewCount);
  } else {
    node.append(short(listing.viewCount));
  }
}

/* ------------------------------------------------------------- public -- */

/**
 * Watch a grid and count what its cards show.
 *
 * An IntersectionObserver rather than a scroll handler on purpose: the browser
 * decides visibility off the main thread, so this costs nothing during the
 * scroll it is measuring.
 *
 * @param {HTMLElement} root  the scrolling grid
 * @returns {{observe: (tile: Element) => void, destroy: () => void}}
 */
export function mountViewCounter(root) {
  const timers = new Map();

  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const tile = entry.target;
      const id = tile._listing?.id;
      if (!id) continue;

      if (entry.isIntersecting) {
        onScreen.set(id, tile);

        if (counted.has(id) || timers.has(id)) continue;

        // Start the dwell clock. Scrolling away before it fires cancels it,
        // which is what keeps a fast flick from counting everything it passed.
        timers.set(id, setTimeout(() => {
          timers.delete(id);
          if (counted.has(id)) return;
          counted.add(id);
          pending.add(id);
          schedule();
        }, DWELL_MS));
      } else {
        clearTimeout(timers.get(id));
        timers.delete(id);
        onScreen.delete(id);
      }
    }
  }, {
    root,
    /* Half the card has to be showing. A sliver at the edge of the screen is
       not somebody looking at a listing. */
    threshold: 0.5,
  });

  /**
   * Pull real counts for what is on screen.
   *
   * This is what keeps every device agreeing. It is a poll rather than a live
   * subscription: the app talks plain REST to Supabase, and a view counter does
   * not justify dragging a realtime websocket client into the bundle. YouTube's
   * counter lags too — what matters is that everyone converges on the same
   * number, not that they get it in the same second.
   */
  async function sync() {
    const ids = [...onScreen.keys()];
    if (!ids.length) return;

    try {
      const rows = await rpc('view_counts', { p_ids: ids.slice(0, 100) });
      for (const row of rows ?? []) paint(row.id, row.view_count, true);
    } catch { /* the count is not worth an error */ }
  }

  const syncTimer = setInterval(() => {
    if (!document.hidden) sync();
  }, 15000);

  return {
    observe(tile) { io.observe(tile); },

    destroy() {
      io.disconnect();
      clearInterval(syncTimer);
      timers.forEach((t) => clearTimeout(t));
      timers.clear();
      onScreen.clear();
    },
  };
}
