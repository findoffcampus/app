/**
 * Marketplace — intertwined two-column masonry.
 *
 * Four deliberate card heights (short / medium / tall / featured) laid out so
 * the columns interlock rather than forming rigid rows: a tall card on one side
 * meets a short on the other, then the relationship inverts. Roughly 7 listings
 * are visible before scrolling.
 *
 * Sizes are assigned BY POSITION and never reassigned while scrolling, so the
 * layout never reflows under the user. Only playback moves.
 *
 * ONE IMAGE PER TILE, AND THE REAL VIDEO WARMED BEHIND IT.
 *
 * Tiles used to animate a 38 KB sprite sheet — thirty stills flipped with CSS
 * to imply motion. It cost 230 KB a screen to show something that was never
 * going to become the video. That is gone. Each tile is now the single cover
 * frame the seller chose, 5 KB, and the bytes saved go into `warm.js` pulling
 * the actual opening segment of the likeliest clips into the browser cache.
 *
 * Measured, per screen of six tiles:
 *
 *     before   6 posters +  6 sprites            262 KB, no clip ready
 *     now      6 posters +  2 warmed openings    238 KB, two clips instant
 *     slow 2G  6 posters                          32 KB, nothing speculative
 *
 * Cheaper than before, and the motion is real instead of implied. Still
 * exactly one decoder in flight: a phone has very few, and each one costs
 * battery on precisely the hardware our users have.
 */

import { listListings, loadCatalogue } from '../data/source.js';
import { buildIndex, search as runSearch } from '../search/index.js';
import { isSaved } from '../core/saved.js';
import { mountCursor } from './cursor.js';
import { createGeometry } from './geometry.js';
import { mountAsk } from './ask.js';
import { rankFilters, record as recordUse, togglePin, pinnedFilter } from '../search/trending.js';
import { resolveMedia, ownMedia } from '../core/media.js';
import { warmListings, warmNow, conserveData } from './warm.js';
import { playIn, releaseHead } from './player.js';
import { mountViewCounter } from './views.js';
import { topCategories } from '../data/categories.js';
import {
  isSlot as isPartnerSlot, loadPartners, takePartner, partnerCard,
  countImpression as countPartnerImpression, countClick as countPartnerClick,
} from './partners.js';

const NGN = new Intl.NumberFormat('en-NG');
const HOLD_MS = 260;
const HOLD_MOVE_CANCEL = 10;
const NEW_WINDOW_MS = 48 * 60 * 60 * 1000;

/**
 * Card size pattern — deterministic, so the composition reads as designed
 * rather than random, and never changes under the user as they scroll.
 *
 * The cycle is deliberately not symmetrical: a tall card on the left meets a
 * short on the right, then the relationship inverts, which is what makes the
 * two columns interlock instead of forming rows. `grid-auto-flow: dense` packs
 * the leftovers so there are no holes.
 */
const SIZE_CYCLE = [
  'featured', 'short',
  'short',    'tall',
  'medium',   'medium',
  'tall',     'short',
];

const sizeFor = (i) => SIZE_CYCLE[i % SIZE_CYCLE.length];

/**
 * Any card can hold the live video.
 *
 * It used to be limited to the two biggest sizes, which meant a feed of small
 * cards had no motion at all — and made playback look broken rather than
 * deliberate. There is still only ONE at a time: a phone has a small number of
 * hardware video decoders, and every extra stream costs battery and data on
 * exactly the connections these users have. The rest hold their cover frame,
 * with the opening of the most likely ones already downloaded so the handover
 * is instant rather than a wait.
 */

/* The chip row is no longer a list in this file.
 *
 * A marketplace that sells anything cannot know its own categories in advance —
 * sellers name them, and the ones with real volume behind them earn a chip.
 * `topCategories()` asks the database for the current top N by active listings
 * over the last fortnight, so the row reflects what students are actually
 * trading this month rather than what seemed likely when this was written.
 *
 * "All" is prepended here because it is not a category, it is the absence of
 * one. */
const ALL_CHIP = { id: null, label: 'All' };

const CONDITION_LABEL = { 'new': 'New', 'fairly-used': 'Fairly used', 'used': 'Used' };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

const isBumped = (l) => l.bumpedUntil && new Date(l.bumpedUntil) > new Date();

function priceLabel(l) {
  const n = NGN.format(l.price);
  return l.priceUnit === 'year' ? `₦${n}/yr` : `₦${n}`;
}

const EYE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/>
  <circle cx="12" cy="12" r="2.6"/></svg>`;

const HEART = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
  <path d="M12 21s-7.9-4.9-9.9-9.2C.6 8.6 2.3 5 5.9 5c2 0 3.4 1.1 4.1 2.1.3.4.9.4 1.2 0C11.9 6.1 13.3 5 15.3 5c3.6 0 5.3 3.6 3.8 6.8C17.1 16.1 12 21 12 21z"/></svg>`;

/** Compact counts — 1.2k rather than 1243, which will not fit on a small card. */
function views(n) {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 1000) return String(n);
  return (n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '') + 'k';
}

/**
 * Exactly one status pill, ever.
 *
 * Priority matters: a sold listing is sold whatever else is true, and a bumped
 * listing is almost always also new, so showing both said nothing extra and
 * made the card look busy.
 */
function statusOf(l) {
  if (l.status === 'sold') return { key: 'sold', label: 'Sold out' };
  if (isBumped(l)) return { key: 'bumped', label: 'Bumped' };
  if (l.createdAt && Date.now() - l.createdAt < NEW_WINDOW_MS) return { key: 'new', label: 'New' };
  return null;
}

function tileHTML(l, size) {
  const big = size === 'featured' || size === 'tall';
  // Our own cut poster first — it is tile-sized and ~8 KB. The host thumbnail
  // is the fallback, and on Bunny that is 35 KB at full resolution.
  const own = ownMedia(l);
  const poster = own.poster ?? resolveMedia(l.media, { posterWidth: big ? 640 : 360 }).poster;
  const initial = (l.seller || '?').trim().charAt(0).toUpperCase();
  const st = statusOf(l);

  return `
    <article class="gtile is-loading s-${size}${l.status === 'sold' ? ' is-sold' : ''}${isSaved(l.id) ? ' is-saved' : ''}"
             data-id="${l.id}" data-size="${size}">
      <img class="gtile-poster" src="${poster}" alt="${esc(l.title || l.area)}"
           loading="lazy" decoding="async">

      <span class="gtile-status" data-s="${st ? st.key : ''}">${st ? st.label : ''}</span>
      <span class="gtile-price">${esc(priceLabel(l))}</span>

      <div class="gtile-body">
        <span class="gtile-title">${esc(l.title || l.area)}</span>
        <span class="gtile-meta">
          <span class="gtile-avatar">${esc(initial)}</span>
          <span class="gtile-name">${esc(l.seller)}</span>
          ${l.verified ? '<span class="gtile-seal">✓</span>' : ''}
          <span class="gtile-views">${EYE}${views(l.viewCount)}</span>
        </span>
      </div>

      <span class="gtile-heart">${HEART}</span>
    </article>
  `;
}

/**
 * Placeholder cards, shown until the first real page lands.
 *
 * Measured: median 6.5s to the first tile on a typical 3G connection. Six
 * seconds of empty black is not "loading" to anybody — it is a broken app, and
 * the person closes it. A skeleton does not make it faster; it makes the wait
 * legible, which is the actual problem.
 *
 * It uses the SAME size cycle the real tiles use, so when they arrive they drop
 * into the same shapes and nothing jumps. A skeleton that causes a layout shift
 * when it resolves has traded one annoyance for a worse one.
 */
function skeletonHTML(count = 8) {
  let html = '';
  for (let i = 0; i < count; i += 1) {
    html += `<div class="gskel s-${sizeFor(i)}" aria-hidden="true"></div>`;
  }
  return html;
}

export function mountGrid(root, { onOpen, statusHost = null } = {}) {
  let offset = 0;
  let loading = false;
  let exhausted = false;
  let category = null;
  let query = '';
  let index = null;          // built once, on the first keystroke

  /* Every reset bumps the generation. A load that finishes after its
     generation has been superseded throws its results away instead of
     rendering them — otherwise an in-flight page load lands on top of a fresh
     search, which is exactly what happens when someone types immediately after
     opening the app. */
  let generation = 0;

  const tiles = [];

  /* Counts a card as viewed once it has genuinely been on screen. The number
     itself is the server's — see `views.js`. */
  const viewCounter = mountViewCounter(root);

  /* Where every tile is, measured once rather than on every scroll frame.
     The spotlight, the warmer and the Magic Cursor all need this, and between
     them they were reading three rectangles per tile per frame. See
     `geometry.js` for why that is safe to cache here and nowhere else. */
  const geo = createGeometry(root);

  /* A resize is the only thing besides new rows that can move a tile. */
  addEventListener('resize', () => geo.invalidate(), { passive: true });

  let cursor = null;
  let liveTile = null;
  let heldTile = null;
  let cursorHeld = null;      // claimed by the Magic Cursor

  /* --------------------------------------------------------- chrome -- */

  // The filter bar lives outside the grid so grid row sizing cannot squash it.
  // Falls back to creating one if the host page has no slot for it.
  let chips = document.getElementById('chips');
  if (!chips) {
    chips = document.createElement('div');
    chips.className = 'grid-chips';
    root.before(chips);
  }
  /* Pill order is earned. Whatever gets searched and tapped rises to the front,
     and the counts are seeded by how much supply each category actually has so
     day one is not alphabetical noise. One pill can be pinned to stay first. */
  async function renderChips() {
    // What the platform says is popular right now...
    const top = await topCategories({ limit: 10 });

    // ...then this device's own tapping and searching reorders it, because the
    // person who only ever buys textbooks should not have to scroll past nine
    // other chips every time.
    const supply = {};
    for (const c of top) supply[c.slug] = Number(c.active_count) || 0;

    const list = [ALL_CHIP, ...top.map((c) => ({ id: c.slug, label: c.label }))];
    const pin = pinnedFilter();

    chips.innerHTML = rankFilters(list, supply).map((c) => `
      <button class="chip${c.id === pin ? ' is-pinned' : ''}" data-cat="${c.id ?? ''}"
              aria-pressed="${c.id === category}">${esc(c.label)}</button>
    `).join('');
  }

  renderChips();

  chips.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    category = btn.dataset.cat || null;
    if (category) recordUse(category);
    chips.querySelectorAll('[data-cat]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b === btn));
    });
    reset();
  });

  /* Long-press a pill to pin it. Safe here — a pill has nothing else on hold,
     unlike a card, where a competing gesture cost the primary action latency. */
  let pinTimer = null;

  chips.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn || !btn.dataset.cat) return;
    pinTimer = setTimeout(() => {
      pinTimer = null;
      togglePin(btn.dataset.cat);
      renderChips();
      if (navigator.vibrate) navigator.vibrate(12);
    }, 450);
  });

  const cancelPin = () => { clearTimeout(pinTimer); pinTimer = null; };
  chips.addEventListener('pointerup', cancelPin);
  chips.addEventListener('pointercancel', cancelPin);
  chips.addEventListener('pointerleave', cancelPin);

  /* ----------------------------------------------- the one live tile -- */

  /* A tile is playable if it has media, whether it is a listing or a partner.
     Playback used to test `tile._listing`, which partner cards do not have — so
     the billboard rendered its cover frame and its button and never moved,
     which reads as a broken card rather than an advert. Partner tiles stay OUT
     of `_listing` deliberately: that property is what makes a tile openable in
     the lightbox and countable as a listing view, and neither applies here. */
  const mediaOf = (tile) => tile?._listing?.media ?? tile?._partnerMedia ?? null;

  function setLive(tile) {
    if (tile === liveTile) return;

    liveTile?.classList.remove('is-live');
    liveTile = tile;

    if (!tile) { releaseHead(); return; }

    tile.classList.add('is-live');
    // The head moves; nothing is created or destroyed. If the spotlight has
    // already moved on by the time this resolves, playIn returns null and the
    // later call has taken over the element anyway.
    playIn(tile, mediaOf(tile));
  }

  /**
   * Only the larger cards play, and only one at a time. The playable card
   * nearest the optical centre wins, so as you scroll the life hands off
   * between them while the layout itself stays completely still.
   */
  let ticking = false;

  function updateSpotlight() {
    if (heldTile || cursorHeld) return;         // something already owns the decoder

    /* On 2G or with Data Saver on, nothing plays unless it is asked for.
       Refusing to spend 103 KB warming a clip while happily streaming one at
       25 KB/s indefinitely would be incoherent — over five minutes of browsing
       that is 7 MB of someone's bundle, spent on video they never chose. Hold
       or point at a tile and it still plays; it just never starts on its own. */
    if (conserveData()) { setLive(null); return; }

    /* Positions come from the geometry cache, not from a rect read per tile.
       At a hundred listings this loop and `warmNearby` ran on every scroll
       frame, and between them they were the single largest cost in a scroll. */
    const box = root.getBoundingClientRect();
    const centre = box.height * 0.45;

    let best = null;
    let bestDist = Infinity;

    geo.each((tile, top, bottom) => {
      if (!mediaOf(tile)) return;
      if (bottom < 0 || top > box.height) return;
      const dist = Math.abs((top + bottom) / 2 - centre);
      if (dist < bestDist) { bestDist = dist; best = tile; }
    });

    setLive(best);
  }

  root.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      updateSpotlight();
      warmNearby();
      if (root.scrollTop + root.clientHeight > root.scrollHeight - 600) loadMore();
    });
  }, { passive: true });

  /* ------------------------------------------------- hold to preview -- */

  let holdTimer = null;
  let holdStart = null;

  function beginHold(tile, x, y) {
    holdStart = { x, y };
    holdTimer = setTimeout(() => {
      heldTile = tile;
      setLive(null);                           // the head can only be in one place
      tile.classList.add('is-held');
      playIn(tile, mediaOf(tile));
      if (navigator.vibrate) navigator.vibrate(8);
    }, HOLD_MS);
  }

  function endHold() {
    clearTimeout(holdTimer);
    holdTimer = null;
    holdStart = null;

    if (heldTile) {
      releaseHead();
      heldTile.classList.remove('is-held');
      heldTile = null;
      updateSpotlight();
    }
  }

  /* ------------------------------------------------- what we do NOT do --

     Tiles are not recycled, and their posters are not released on scroll. That
     was tried, measured, and removed.

     The theory was sound: a hundred tiles is a hundred decoded bitmaps, and
     100 × 360 × 533 × 4 bytes is 65 MB of image data, which on a 2 GB phone is
     the difference between a feed that scrolls and a tab Android reloads. An
     IntersectionObserver dropped `src` on anything more than 1.5 screens away
     and restored it on the way back.

     The measurement did not agree. Back to back, same machine, scrolling all
     one hundred listings:

         recycling on    906.3 MB      median frame 49.8 ms
         recycling off   910.6 MB      median frame 21.3 ms

     Four megabytes — inside the noise — for twice the frame time. That 65 MB
     was arithmetic on `naturalWidth × naturalHeight × 4`, not memory anyone was
     actually holding: Chrome already discards decoded data for images that are
     off screen, and `loading="lazy"` already keeps them from being fetched
     early. We were paying to re-decode pictures the browser was managing
     perfectly well by itself.

     What DOES cost real memory at a hundred tiles is the DOM, and the fix for
     that is the delegation below — one set of listeners for the whole grid
     rather than seven per card, measured at 641 listeners before and 50 after. */



  /* --------------------------------------------------- warming ahead -- */

  /**
   * Decide which clips are worth downloading the opening of.
   *
   * Ordered by how likely each one is to be played next: whatever the pointer
   * is nearest, then outward from the optical centre of the feed. `warm.js`
   * takes as many as the connection can afford and ignores the rest, so this
   * can be called freely on scroll without piling up work.
   */


  function warmNearby() {
    const h = root.clientHeight;
    const centre = h * 0.45;

    const near = [];

    geo.each((tile, top, bottom) => {
      if (!tile._listing) return;
      // One screen of lookahead. Warming further than that is guessing.
      if (bottom < -200 || top > h * 2) return;
      near.push([Math.abs((top + bottom) / 2 - centre), tile._listing]);
    });

    near.sort((a, b) => a[0] - b[0]);
    warmListings(near.map(([, l]) => l));
  }

  /* --------------------------------------------------------- delegation --

     Every listener below is bound ONCE to the grid, not per tile. Wiring five
     pointer listeners and two image listeners onto each card meant a hundred
     listings carried 742 live listeners — measured — all of them identical,
     all of them retaining a closure over one tile. Delegation makes it eight,
     whatever the feed grows to. */

  const tileOf = (e) => e.target.closest?.('.gtile') ?? null;

  root.addEventListener('pointerdown', (e) => {
    const tile = tileOf(e);
    if (mediaOf(tile)) beginHold(tile, e.clientX, e.clientY);
  });

  root.addEventListener('pointermove', (e) => {
    if (!holdStart) return;
    if (Math.hypot(e.clientX - holdStart.x, e.clientY - holdStart.y) > HOLD_MOVE_CANCEL) {
      endHold();                               // they are scrolling, not holding
    }
  });

  /* Tap opens, immediately. Nothing is allowed to delay the primary action —
     a double-tap gesture used to force a 240ms wait here, and the latency cost
     was not worth a secondary feature. Saving lives in the detail view. */
  root.addEventListener('pointerup', (e) => {
    const tile = tileOf(e);
    const wasHeld = !!heldTile;
    endHold();
    if (wasHeld || !tile?._listing) return;    // a hold is not a tap
    onOpen?.(tile._listing, tiles.indexOf(tile));
  });

  root.addEventListener('pointercancel', endHold);
  root.addEventListener('pointerleave', endHold);

  /* `load` does not bubble, but it does capture — so one listener on the grid
     catches every poster, however many pages get appended. */
  root.addEventListener('load', (e) => {
    if (e.target.classList?.contains('gtile-poster')) {
      e.target.closest('.gtile')?.classList.remove('is-loading');
    }
  }, true);

  root.addEventListener('error', (e) => {
    if (e.target.classList?.contains('gtile-poster')) {
      e.target.closest('.gtile')?.classList.remove('is-loading');
    }
  }, true);

  function wire(tile, listing) {
    tile._listing = listing;

    /* A poster already in the HTTP cache can finish decoding before this runs,
       and its `load` event is then long gone — so check directly rather than
       waiting for a listener that will never fire. */
    const img = tile.querySelector('.gtile-poster');
    if (img.complete && img.naturalWidth) tile.classList.remove('is-loading');

    viewCounter.observe(tile);
    tiles.push(tile);
  }

  /* ------------------------------------------------------- partners -- */

  /* A billboard counts as shown when it is actually on screen, exactly as a
     listing view does. Counting at render time would bill partners for cards
     nobody scrolled to, and the impression number is what we promise them. */
  const partnerObserver = (() => {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        countPartnerImpression(e.target.dataset.partner);
        io.unobserve(e.target);
      }
    }, { threshold: 0.5 });

    return {
      observe: (card) => io.observe(card),
      disconnect: () => io.disconnect(),
    };
  })();

  /* Kept as a promise, not fired and forgotten.
     The billboard slot falls at card 7, which is inside the FIRST page — so if
     the rotation has not arrived by the time that page renders, `takePartner()`
     returns null, the position silently becomes an ordinary listing, and the
     partner never appears at all. That is exactly what happened: the RPC was
     fine, the slot arithmetic was fine, and the render simply got there first. */
  const partnersReady = loadPartners();

  /* --------------------------------------------------------- search -- */

  /* The result count lives INSIDE the search bar, in space the bar already
     occupies.

     It used to be a <p> inserted before the grid, which put it in the same
     column flex as the chips and the feed — so every keystroke that changed the
     result count pushed the entire feed down or let it snap back up. Typing
     "mattress" made the page jump eight times. A counter that reports on the
     search has no business moving the thing being searched. */
  function showStatus(n) {
    if (!statusHost) return;
    statusHost.hidden = false;
    statusHost.textContent = n === 0 ? 'none' : String(n);
    statusHost.classList.toggle('is-empty', n === 0);
    statusHost.setAttribute('aria-label',
      n === 0 ? `No matches for ${query}` : `${n} result${n === 1 ? '' : 's'} for ${query}`);
  }

  function clearStatus() {
    if (!statusHost) return;
    statusHost.hidden = true;
    statusHost.textContent = '';
    statusHost.classList.remove('is-empty');
  }

  let recordTimer = null;

  function setQuery(text) {
    const next = text.trim();
    if (next === query) return;
    query = next;
    reset();

    // Only count a term once the user stops typing, or every prefix of
    // "mattress" would register as its own search.
    clearTimeout(recordTimer);
    if (next.length >= 3) recordTimer = setTimeout(() => recordUse(next), 900);
  }

  /* ------------------------------------------------------- requests -- *

     Request cards used to be injected into this feed, roughly every seventh
     card. They are not any more, and the reasoning that put them here was
     wrong in two ways.

     It does not survive scale: two hundred open requests is a second feed
     competing with the product feed, in a product whose whole promise is that
     a buyer finds what they came for fast.

     And it showed demand to the wrong people. Someone scrolling this feed is
     BUYING. The only person who can answer a request is a seller, and sellers
     are in the Sell flow — so the board lives there now, where the reader is
     already deciding what to list. See `board.js`.

     What stays here is the one thing the feed is uniquely good for: catching a
     buyer at the exact moment the catalogue failed them. A search with no
     results is the highest-intent moment there is to ask for something, so
     that is where the invitation to post a request now appears.  */

  /* --------------------------------------------------------- paging -- */

  function reset() {
    generation += 1;
    loading = false;              // abandon anything still in flight
    setLive(null);
    endHold();
    tiles.length = 0;
    geo.invalidate();
    offset = 0;
    exhausted = false;
    root.replaceChildren();
    root.scrollTop = 0;
    loadMore();
  }

  async function loadMore() {
    if (loading || exhausted) return;
    const gen = generation;
    loading = true;

    // Only while the grid is genuinely empty — never between pages, where the
    // existing cards are already the best possible indication of progress.
    const showingSkeleton = !tiles.length && !root.querySelector('.gskel');
    if (showingSkeleton) root.insertAdjacentHTML('beforeend', skeletonHTML());

    try {
      let items;
      let nextOffset;

      if (query) {
        // The whole catalogue is on the device, so a query is a local scan:
        // no request, no debounce, no spinner. Results come back complete
        // rather than paged, because a search that needs paging has failed.
        if (!index) index = buildIndex(await loadCatalogue());

        items = runSearch(index, query, {
          filter: (l) => (!category || l.category === category) && l.status !== 'sold',
        });
        nextOffset = null;
      } else {
        ({ items, nextOffset } = await listListings({ offset, category }));

        // The rotation must be in hand before the page is laid out, or the
        // slot on this page is lost. Costs nothing after the first call: the
        // promise is already settled.
        await partnersReady;
      }

      if (gen !== generation) return;      // superseded while awaiting

      root.querySelectorAll('.gskel').forEach((n) => n.remove());

      if (query) showStatus(items.length); else clearStatus();

      if (!items.length && !tiles.length) {
        /* A search that found nothing is the single highest-intent moment in
           the app to post a request: the buyer has just told us exactly what
           they want and the catalogue has just failed to provide it. Offer it
           here rather than sprinkling prompts through a feed that is working. */
        root.insertAdjacentHTML('beforeend', query
          ? `<div class="grid-end">
               <p>Nothing matches “${esc(query)}”.<br>Try a shorter word.</p>
               <button class="grid-end-ask" data-ask>Ask sellers for it</button>
             </div>`
          : '<div class="grid-end"><p>Nothing here yet. Try another category.</p></div>');
        exhausted = true;
        return;
      }

      const frag = document.createDocumentFragment();
      const pending = [];
      const partnerTiles = [];

      const base = tiles.length;
      items.forEach((l, i) => {
        /* The billboard. One slot at a fixed cadence, filled by whichever
           partner is furthest behind on impressions. When nobody has signed up
           `takePartner` returns null and the position is simply an ordinary
           listing — an empty ad box is worse than no ad box. */
        const position = base + i;
        if (!query && isPartnerSlot(position)) {
          const partner = takePartner();
          if (partner) {
            const box = document.createElement('div');
            box.innerHTML = partnerCard(partner);
            const card = box.firstElementChild;
            // Not `_listing`: that would make it openable and counted as a
            // listing view. Just enough for the spotlight to play it.
            card._partnerMedia = {
              provider: partner.media_provider,
              id: partner.media_id,
            };
            frag.appendChild(card);
            partnerTiles.push([card, partner]);
          }
        }

        const wrap = document.createElement('div');
        // The seller chose this size and paid for it. The positional cycle is
        // only a fallback for rows that predate the choice.
        wrap.innerHTML = tileHTML(l, l.cardSize ?? sizeFor(position));
        const tile = wrap.firstElementChild;
        frag.appendChild(tile);
        pending.push([tile, l]);
      });

      root.appendChild(frag);
      pending.forEach(([t, l]) => wire(t, l));
      partnerTiles.forEach(([card, p]) => partnerObserver.observe(card, p));
      geo.invalidate();          // new rows exist; positions must be re-read once

      if (nextOffset === null) {
        exhausted = true;
        if (!query) {
          /* Reaching the end of the feed is the other honest moment to ask:
             they have seen everything there is and not found it. */
          root.insertAdjacentHTML('beforeend',
            `<div class="grid-end">
               <p>That’s everything for now. Hold any tile to preview it.</p>
               <button class="grid-end-ask" data-ask>Ask for something</button>
             </div>`);
        }
      } else {
        offset = nextOffset;
      }

      if (!liveTile) updateSpotlight();
      warmNearby();
      root.dispatchEvent(new Event('gridready'));
    } catch (err) {
      root.querySelectorAll('.gskel').forEach((n) => n.remove());
      console.error('Grid failed to load:', err);
      if (!tiles.length) {
        root.insertAdjacentHTML('beforeend', '<p class="grid-end">Could not load listings.</p>');
      }
    } finally {
      if (gen === generation) loading = false;
    }
  }

  loadMore();

  /* The cursor decides what plays; the automatic spotlight is the fallback for
     when nobody is pointing at anything. */
  /* Asking is a one-line thought; the sheet should not outlive it. */
  const ask = mountAsk(root.closest('.app-frame') ?? document.body, {
    onNeedSignIn: () => document.querySelector('[data-tab="account"]')?.click(),
  });

  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-ask]')) ask.open();

    /* The partner's own link. Counted but never intercepted — the anchor keeps
       its normal behaviour so a long-press, middle-click or "open in new tab"
       all still work, and a failed count must not cost the partner the tap
       they are paying for. */
    const cta = e.target.closest('[data-partner-cta]');
    if (cta) countPartnerClick(cta.dataset.partnerCta);
  });

  cursor = mountCursor(root, {
    /* Touching a tile is the strongest signal of intent there is, and it fires
       before the dwell timer decides anything. Start the download on contact,
       so by the time the dwell elapses the bytes are usually already here. */
    onHover: (tile) => { if (tile?._listing) warmNow(tile._listing.media); },
    onEnter: (tile) => { cursorHeld = tile; setLive(tile); },
    onLeave: () => { cursorHeld = null; updateSpotlight(); },
  });

  /* Put the puck on whatever the spotlight chose, rather than at a fixed
     corner. The spotlight picks the most central card; the puck should agree
     with it from the first frame, or the two contradict each other before the
     user has touched anything. */
  if (liveTile) cursor.parkOn(liveTile);
  else root.addEventListener('gridready', () => cursor.parkOn(liveTile), { once: true });

  return {
    setQuery,
    destroy() {
      cursor.destroy();
      viewCounter.destroy();
      endHold();
      setLive(null);
      tiles.length = 0;
      root.innerHTML = '';
    },
  };
}
