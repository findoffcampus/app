/**
 * Video playback.
 *
 * One owner of play/pause for the whole feed. The MVP had two IntersectionObservers
 * fighting over the same <video> elements with different roots and thresholds —
 * one playing after a 250ms timer, the other pausing and resetting currentTime —
 * which is a large part of why its scroll stuttered.
 *
 * Delivery is adaptive-bitrate HLS. Safari and iOS play it natively; everywhere
 * else hls.js is loaded lazily, and only once, the first time a non-native
 * browser actually needs it. A browser that can do neither falls back to MP4.
 */

import { resolveMedia, tileMedia } from '../core/media.js';

const HLS_CDN = 'https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';

let hlsLoader = null;

/** Load hls.js once, on demand. Returns the Hls constructor, or null if blocked. */
function loadHls() {
  if (hlsLoader) return hlsLoader;

  hlsLoader = new Promise((resolve) => {
    if (window.Hls) return resolve(window.Hls);

    const s = document.createElement('script');
    s.src = HLS_CDN;
    s.async = true;
    s.onload = () => resolve(window.Hls ?? null);
    s.onerror = () => resolve(null);      // fall back to MP4 rather than dying
    document.head.appendChild(s);
  });

  return hlsLoader;
}

function nativeHls(video) {
  return video.canPlayType('application/vnd.apple.mpegurl') !== '';
}

/**
 * Attach a source to a <video>. Idempotent — calling twice on the same element
 * is a no-op.
 *
 * This is the LIGHTBOX path. The grid does not use it: the grid has a single
 * shared element and player (see `playIn` below) because there it is worth
 * 90ms of setup per hover to avoid rebuilding them. The lightbox opens once,
 * deliberately, and is a real viewing surface, so it gets its own element with
 * a proper buffer and full ABR.
 *
 * @param {HTMLVideoElement} video
 * @param {object} media  listing.media descriptor
 */
export async function attachSource(video, media) {
  if (video.dataset.armed === '1') return;
  video.dataset.armed = '1';

  const { hls, mp4, poster } = resolveMedia(media);

  video.poster = poster;
  video.muted = true;              // required for autoplay on every mobile browser
  video.loop = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.disablePictureInPicture = true;
  video.setAttribute('controlslist', 'nodownload');

  if (nativeHls(video)) {
    video.src = hls;
    return;
  }

  const Hls = await loadHls();

  if (Hls && Hls.isSupported()) {
    const inst = new Hls({
      // Tuned for a scrolling feed on an unreliable connection: keep the
      // buffer short so we are not paying for video the user scrolls past,
      // but start conservatively so first frame arrives fast.
      maxBufferLength: 12,
      maxMaxBufferLength: 30,
      startLevel: -1,              // let ABR pick from the bandwidth estimate
      capLevelToPlayerSize: true,  // never fetch a rendition larger than the box
    });

    inst.loadSource(hls);
    inst.attachMedia(video);
    video._hls = inst;             // held so destroy() can clean it up
    return;
  }

  video.src = mp4;                 // last resort
}

/** Release decoder and network resources when a card leaves the window. */
export function detachSource(video) {
  if (video._hls) {
    video._hls.destroy();
    video._hls = null;
  }
  video.removeAttribute('src');
  video.load();
  video.dataset.armed = '';
}

/* ============================================================================
   The video head — one element, one player, moved between tiles
   ============================================================================

   Measured, wall-clock, from "start this clip" to its first segment buffered:

       cold, a new Hls() per tile            1529 ms
       warmed, a new Hls() per tile            96 ms
       warmed, ONE Hls() reused                11 ms

   Warming the bytes removes the download. Reusing the player removes what is
   left, which turns out to be nearly all of it: constructing hls.js, opening a
   MediaSource, negotiating a SourceBuffer and waiting for the element to reach
   HAVE_METADATA costs roughly 90ms of pure setup that has nothing to do with
   the network. Paying that on every hover is what made playback feel like a
   request rather than a response.

   So the grid owns exactly ONE <video> and ONE hls.js instance, and moves that
   element into whichever tile is playing. Reparenting a media element inside
   the same document does not reset it, so the SourceBuffer survives the move
   and only the segment data changes.

   This also makes the one-decoder rule structural instead of a convention that
   every new code path has to remember: there is only one element, so there can
   only ever be one stream. And a feed of forty tiles now holds one <video>
   rather than forty, which on a mid-range Android is a real memory saving.
   ---------------------------------------------------------------------------- */

let head = null;

function ensureHead() {
  if (head) return head;

  const video = document.createElement('video');
  video.className = 'gtile-video';
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'none';
  video.disablePictureInPicture = true;
  video.setAttribute('controlslist', 'nodownload');

  /* Moving one element between tiles means the frame left over from the LAST
     clip travels with it. Without this the new tile flashes the previous
     listing for a moment before its own first frame arrives, which reads as a
     glitch. Hide it on a clip change and let the poster show through until the
     video is genuinely painting: `timeupdate` is the honest signal, because it
     only fires once frames are actually advancing. */
  video.addEventListener('timeupdate', () => { video.style.opacity = ''; });

  head = { video, hls: null, id: null };
  return head;
}

/**
 * Play `media` inside `tile`, moving the single video element there.
 *
 * @returns {Promise<HTMLVideoElement|null>} null if the request was superseded
 *   by a later one before it could start — the caller should do nothing.
 */
export async function playIn(tile, media) {
  const h = ensureHead();
  const token = Symbol('play');
  h.token = token;

  // Under the overlays, not over them: the poster is the first child and the
  // price, status pill and seller row all come after and must stay on top.
  const poster = tile.querySelector('.gtile-poster');
  if (h.video.parentNode !== tile) tile.insertBefore(h.video, poster?.nextSibling ?? null);

  // Same clip as last time — the buffer is still there, just resume.
  if (h.id === media.id && (h.hls || h.video.src)) {
    play(h.video);
    return h.video;
  }

  /* The TILE source, not the full ladder. A grid tile is 177 CSS pixels wide
     and every player we hand a master playlist to climbs to 720p on a high-DPR
     phone — measured, 413–527 KB per four-second segment against 72–105 KB at
     240p. See `tileMedia` for why `capLevelToPlayerSize` does not save us. */
  const { hls, mp4, single } = tileMedia(media);
  h.id = media.id;
  h.video.style.opacity = '0';       // until this clip's own frames arrive

  if (nativeHls(h.video)) {
    /* Native HLS exposes no ABR controls at all — Safari and the Android
       builds that ship it will happily choose the top rendition. Handing it a
       single-rung playlist is the only way to hold the line there. */
    h.video.src = hls;
    play(h.video);
    return h.video;
  }

  if (!h.hls) {
    const Hls = await loadHls();
    if (h.token !== token) return null;

    if (!Hls || !Hls.isSupported()) {
      h.video.src = mp4;                 // last resort, and permanent for this session
      play(h.video);
      return h.video;
    }

    h.hls = new Hls({
      maxBufferLength: 6,
      maxMaxBufferLength: 12,
      /* Level 0 is the only level when `single` is true. Kept explicit so a
         provider without a per-rung URL still starts on the cheapest rung —
         that is the one `warm.js` pulled into the HTTP cache, so the first
         segment costs no network at all. */
      startLevel: 0,
      capLevelToPlayerSize: true,
      /* Without this, the cap is computed in DEVICE pixels: a 177 CSS px box
         on a 2.75 DPR screen asks for 487, and the smallest rung that covers
         487 is 720p. So the option that reads as a safety net was selecting
         the largest rendition on precisely the phones that can least afford
         it. Capping by CSS pixels picks 240p, which is what the tile shows. */
      ignoreDevicePixelRatio: true,
    });
    h.hls.attachMedia(h.video);
  }

  h.hls.loadSource(hls);
  play(h.video);
  return h.video;
}

/**
 * Stop whatever the head is playing and take it back out of the grid.
 *
 * The element and the player instance are kept alive on purpose — throwing them
 * away is precisely the 90ms we just measured our way out of paying.
 */
export function releaseHead() {
  if (!head) return;
  head.token = null;
  head.video.pause();
  head.hls?.stopLoad();
  head.video.style.opacity = '';
  head.video.remove();
}

/** True when the head is currently sitting in this tile. */
export const headIsIn = (tile) => !!head && head.video.parentNode === tile;

export function play(video) {
  const p = video.play();
  if (p) p.catch(() => { /* autoplay refused until the user interacts */ });
}

export function pause(video) {
  video.pause();
}
