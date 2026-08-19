/**
 * Frame extraction — the poster and the animated preview, made on the device.
 *
 * This exists because Bunny has no image transformations. Cloudinary could
 * serve a poster at any width (`w_320` gave 9.8 KB); Bunny serves one
 * thumbnail.jpg at source resolution — 35 KB measured — and that is the only
 * size on offer. Six tiles becomes 210 KB a screen instead of 59 KB.
 *
 * So we cut our own, at exactly the size the tile renders, from a video we
 * already have in memory. Costs nothing, uploads in a few KB, and works the
 * same whatever the video host does next.
 *
 * The animated preview is a SPRITE SHEET rather than an animated WebP: N frames
 * tiled into one ordinary image, animated with CSS `steps()`. Encoding animated
 * WebP in a browser needs a wasm encoder; a sprite needs a canvas. Same bytes,
 * no dependency, and it costs no video decoder to play.
 */

export const POSTER_WIDTH = 360;       // ~2x the 197px column, for retina
export const SPRITE_FRAMES = 10;
export const SPRITE_SECONDS = 2;       // loop the first two seconds
export const SPRITE_FRAME_WIDTH = 180; // each cell — small, it is a flipbook

/**
 * Load a recorded blob into a detached <video> that can be seeked frame-exact.
 *
 * MediaRecorder webm often reports `duration: Infinity` because the header is
 * written before the length is known. Seeking past the end forces the browser
 * to resolve it — without this, every seek silently lands on frame zero.
 */
export function loadVideo(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');

    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    const cleanup = () => URL.revokeObjectURL(url);

    video.addEventListener('error', () => { cleanup(); reject(new Error('cannot decode clip')); });

    video.addEventListener('loadedmetadata', () => {
      if (video.duration === Infinity || Number.isNaN(video.duration)) {
        video.currentTime = 1e101;                 // force duration resolution
        video.addEventListener('timeupdate', function once() {
          video.removeEventListener('timeupdate', once);
          video.currentTime = 0;
          resolve({ video, release: cleanup });
        }, { once: true });
      } else {
        resolve({ video, release: cleanup });
      }
    }, { once: true });
  });
}

/** Seek and wait for the frame to actually be painted. */
export function seek(video, seconds) {
  return new Promise((resolve) => {
    const target = Math.max(0, Math.min(seconds, (video.duration || 0) - 0.05));
    if (Math.abs(video.currentTime - target) < 0.01) return resolve();
    video.addEventListener('seeked', () => resolve(), { once: true });
    video.currentTime = target;
  });
}

function encode(canvas, quality = 0.72) {
  return new Promise((resolve) => {
    // WebP where available — roughly a third smaller than JPEG at the same
    // perceived quality. Safari falls back to JPEG on its own.
    canvas.toBlob((b) => resolve(b), 'image/webp', quality);
  });
}

/**
 * Cover-fit a source frame into a target box, matching the tile's own
 * `object-fit: cover`, so what the seller picks is what the buyer sees.
 */
function drawCover(ctx, video, w, h, focusY = 0.42) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const scale = Math.max(w / vw, h / vh);
  const dw = vw * scale;
  const dh = vh * scale;

  ctx.drawImage(video, (w - dw) / 2, (h - dh) * focusY, dw, dh);
}

/**
 * One frame, at tile size.
 * @returns {Promise<{blob: Blob, width: number, height: number}>}
 */
export async function posterAt(video, seconds, { width = POSTER_WIDTH, ratio = 4 / 3 } = {}) {
  await seek(video, seconds);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.round(width * ratio);

  const ctx = canvas.getContext('2d', { alpha: false });
  drawCover(ctx, video, canvas.width, canvas.height);

  return { blob: await encode(canvas, 0.75), width: canvas.width, height: canvas.height };
}

/**
 * A flipbook of the first couple of seconds, as one image.
 *
 * Sizing note, from the one hard number we have: Bunny's animated preview was
 * 1,133 KB for 239 frames at 1256x720, i.e. ~4.85 KB per frame. A frame here is
 * about a twentieth of those pixels, so ten of them should land near 10 KB —
 * cheaper than the 35 KB still Bunny would have served. Worth confirming with a
 * real measurement rather than trusting the arithmetic.
 */
export async function spriteSheet(video, {
  frames = SPRITE_FRAMES,
  seconds = SPRITE_SECONDS,
  frameWidth = SPRITE_FRAME_WIDTH,
  ratio = 4 / 3,
} = {}) {
  const frameHeight = Math.round(frameWidth * ratio);
  const span = Math.min(seconds, video.duration || seconds);

  const canvas = document.createElement('canvas');
  canvas.width = frameWidth * frames;
  canvas.height = frameHeight;

  const ctx = canvas.getContext('2d', { alpha: false });

  for (let i = 0; i < frames; i += 1) {
    await seek(video, (span / frames) * i);

    ctx.save();
    ctx.translate(i * frameWidth, 0);
    ctx.beginPath();
    ctx.rect(0, 0, frameWidth, frameHeight);
    ctx.clip();
    drawCover(ctx, video, frameWidth, frameHeight);
    ctx.restore();
  }

  return {
    blob: await encode(canvas, 0.62),   // lower quality is invisible in motion
    frames,
    frameWidth,
    frameHeight,
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Recommend a card size from the clip's own shape.
 *
 * A tall clip of a whole room deserves a tall card; a wide clip of a textbook on
 * a desk does not. Suggesting rather than deciding — the seller still chooses,
 * and pays accordingly.
 */
export function suggestCardSize(video) {
  const ratio = video.videoHeight / video.videoWidth;

  if (ratio >= 1.6) return 'featured';    // full-height portrait
  if (ratio >= 1.2) return 'tall';
  if (ratio >= 0.95) return 'medium';     // roughly square
  return 'short';                         // landscape
}
