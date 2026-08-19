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

import { resolveMedia } from '../core/media.js';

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
 * is a no-op, so the feed can re-arm a recycled card safely.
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
      startLevel: -1,              // let ABR pick from bandwidth estimate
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

export function play(video) {
  const p = video.play();
  if (p) p.catch(() => { /* autoplay refused until the user interacts */ });
}

export function pause(video) {
  video.pause();
}
