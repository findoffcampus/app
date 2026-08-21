/**
 * Warming — download the start of a clip before anyone asks for it.
 *
 * This replaces the sprite sheet, and it is a straight trade of one cost for a
 * cheaper one. A sprite was 38 KB per tile of *fake* motion that could never
 * become the real video. The first HLS segment is 103 KB at 240p and IS the
 * real video — so the tile goes from "picture" to "playing" with no download
 * left to do.
 *
 * WHY NOT HALF THE CLIP.
 *
 * The intuition is that instant playback needs a lot of the video buffered. It
 * does not. Delivery is HLS in four-second segments, and playback begins the
 * moment segment ZERO lands. Measured on our own footage:
 *
 *     240p  segment 0   103 KB      full 20s clip @240p   ~508 KB
 *     360p  segment 0   202 KB      full 20s clip @480p  ~1250 KB
 *
 * So half of a capped 20-second clip is ~625 KB against 103 KB for the same
 * user-visible result. Six tiles: 3.7 MB versus 206 KB for the two that are
 * actually likely to be played. On a 50 KB/s connection that is 75 seconds
 * against 4. Buffering the rest is the player's job, in the background, once
 * the user has committed by hovering — not the grid's job, speculatively, for
 * six clips that will mostly never be watched.
 *
 * WHY THE URLS ARE GUESSED.
 *
 * Warming through the playlists would cost three round trips before the first
 * byte of video. Bunny's layout is stable and derivable, so we go straight at
 * the segment. If the convention ever changes the fetch 404s, nothing breaks,
 * and playback simply falls back to loading on demand as it does today.
 */

import { warmUrls } from '../core/media.js';

/** id -> true once warmed (or failed — either way, do not try again). */
const seen = new Map();

const queue = [];
let running = 0;

/** Deepest the queue may get before the oldest entry is dropped. */
const MAX_QUEUE = 6;

/**
 * How many clips are worth warming right now.
 *
 * Zero on a 2G connection or with Data Saver on: there, the honest thing is a
 * fast grid of posters, and a hover that takes a moment. Warming would spend
 * the user's whole budget on video they did not ask for.
 */
export function conserveData() {
  const c = navigator.connection;
  return !!c?.saveData || c?.effectiveType === '2g' || c?.effectiveType === 'slow-2g';
}

function budget() {
  const c = navigator.connection;

  if (c?.saveData) return 0;

  switch (c?.effectiveType) {
    case 'slow-2g':
    case '2g': return 0;
    case '3g': return 2;
    default:   return 4;          // 4g, or a browser that will not say
  }
}

const lanes = () => (navigator.connection?.effectiveType === '3g' ? 1 : 2);

function pump() {
  while (running < lanes() && queue.length) {
    const job = queue.shift();
    running += 1;
    job().finally(() => { running -= 1; pump(); });
  }
}

/**
 * Pull one clip's opening into the HTTP cache.
 *
 * Nothing is stored in JS — the bytes live in the browser's own cache with the
 * thirty-day `max-age` Bunny already sends, so hls.js finds them there without
 * being told they exist. That also means a warm survives a page reload, which
 * an in-memory buffer would not.
 */
function warmOne(media) {
  const urls = warmUrls(media);
  if (!urls) return Promise.resolve();

  // `priority: 'low'` keeps this behind the posters, which are what the user is
  // actually looking at. Chrome honours it; everywhere else ignores it safely.
  const grab = (url) => fetch(url, {
    mode: 'cors',
    credentials: 'omit',
    priority: 'low',
  }).then((r) => r.ok && r.arrayBuffer());

  /* The variant playlist, then its first segment — and NOT the master.
   *
   * A grid tile is handed the single low rung directly rather than the master
   * playlist (see `tileMedia`), so the master is never read during playback and
   * warming it was a round trip spent on a file nobody opens. At 300 ms of
   * latency that is the expensive part, not the three kilobytes. */
  return grab(urls.variant)
    .then(() => grab(urls.segment))
    .catch(() => { /* a warm that fails costs nothing but the attempt */ });
}

/**
 * Warm the openings of these listings, best first.
 *
 * Call it with candidates in priority order — nearest the pointer, then nearest
 * the centre of the screen. Anything past the connection's budget is dropped
 * rather than queued, so a fast scroll cannot pile up work behind itself.
 */
export function warmListings(listings) {
  const max = budget();
  if (max <= 0) return;

  let taken = 0;

  for (const l of listings) {
    if (taken >= max) break;

    const id = l?.media?.id;
    if (!id || seen.has(id)) continue;

    seen.set(id, true);
    taken += 1;
    queue.push(() => warmOne(l.media));
  }

  if (queue.length) pump();
}

/** Has this clip's opening already been pulled down? */
export const isWarm = (media) => !!media?.id && seen.has(media.id);

/**
 * Jump one clip to the front, because the user is pointing at it.
 *
 * Hovering is the strongest signal of intent we get, and it outranks whatever
 * the scroll position guessed a moment ago.
 *
 * This used to skip the connection budget entirely, which made it the one way
 * to spend a 2G user's data against their wishes: `warmListings` refuses to
 * queue anything on 2G or with Data Saver on, but every tile a dragged cursor
 * crossed came through here instead. Measured, a single drag of the Magic
 * Cursor pulled 130–370 KB that way, on any connection. The budget applies
 * here too now — pointing at a tile still plays it, it just does not download
 * the opening of everything the pointer passed over on the way.
 */
export function warmNow(media) {
  if (budget() <= 0) return;
  if (!media?.id || seen.has(media.id)) return;

  /* A fast drag can nominate tiles far quicker than two lanes can drain them.
     Past a certain depth the queue is no longer a prediction of what the user
     wants next, it is a record of where they have already been, so drop the
     oldest rather than letting it run on. */
  if (queue.length >= MAX_QUEUE) queue.pop();

  seen.set(media.id, true);
  queue.unshift(() => warmOne(media));
  pump();
}
