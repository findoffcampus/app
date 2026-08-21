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
 * There is no longer an animated preview here. Tiles used to flip through a
 * thirty-frame sprite sheet, which cost 38 KB per listing to deliver and — more
 * to the point — cost the SELLER thirty video seeks on their phone before the
 * upload could even begin. The grid now warms the opening of the real clip
 * instead, so the motion a buyer sees is the video rather than an impression of
 * it, and publishing got materially faster on the cheap hardware most sellers
 * are holding.
 */

export const POSTER_WIDTH = 360;       // ~2x the 197px column, for retina

/**
 * Load a recorded blob into a detached <video> that can be seeked frame-exact.
 *
 * MediaRecorder webm often reports `duration: Infinity` because the header is
 * written before the length is known. Seeking past the end forces the browser
 * to resolve it — without this, every seek silently lands on frame zero.
 */
export function loadVideo(blob, knownMs = 0) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const video = document.createElement('video');

    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    const cleanup = () => URL.revokeObjectURL(url);
    let settled = false;

    function finish() {
      if (settled) return;
      settled = true;
      video._duration = resolveDuration(video, knownMs);
      resolve({ video, duration: video._duration, release: cleanup });
    }

    video.addEventListener('error', () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('cannot decode clip'));
    });

    video.addEventListener('loadedmetadata', () => {
      if (Number.isFinite(video.duration) && video.duration > 0) return finish();

      // MediaRecorder writes its header before it knows the length, so duration
      // arrives as Infinity. The old trick — seeking to a huge timestamp to make
      // the browser work it out — makes some builds request an impossible byte
      // range and fail the decode outright.
      //
      // We already know the length: the recorder timed it. So wait briefly for
      // the browser to volunteer a duration, then fall back to what we measured.
      const onDur = () => { if (Number.isFinite(video.duration) && video.duration > 0) finish(); };
      video.addEventListener('durationchange', onDur);
      setTimeout(finish, 400);
    }, { once: true });
  });
}

/**
 * The clip's real length, in order of trustworthiness: what the element says,
 * then what it admits is seekable, then what the recorder measured.
 */
function resolveDuration(video, knownMs = 0) {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;

  try {
    if (video.seekable?.length) {
      const end = video.seekable.end(video.seekable.length - 1);
      if (Number.isFinite(end) && end > 0) return end;
    }
  } catch { /* not seekable yet */ }

  return knownMs > 0 ? knownMs / 1000 : 0;
}

/** Length in seconds, never Infinity. */
export const durationOf = (video) => video._duration || resolveDuration(video);

/** Seek and wait for the frame to actually be painted. */
export function seek(video, seconds) {
  return new Promise((resolve) => {
    const target = Math.max(0, Math.min(seconds, Math.max(0, durationOf(video) - 0.05)));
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

/* ------------------------------------------------------- frame picking -- */

/**
 * Score how sharp a frame is.
 *
 * Gradient energy: sum the difference between neighbouring pixels. A blurred or
 * motion-smeared frame has gentle transitions and scores low; a crisp one has
 * hard edges and scores high. Cheap enough to run on a dozen frames on a phone,
 * and good enough to keep a seller from picking the frame where they were still
 * moving the camera.
 */
function sharpness(ctx, w, h) {
  const { data } = ctx.getImageData(0, 0, w, h);
  let energy = 0;

  // Every 2px, and luma only — precision here buys nothing.
  // Bounds stop TWO short of each edge, not one: each sample reads two pixels
  // right and two rows down, and running past the array yields undefined,
  // which silently poisons the whole score to NaN.
  for (let y = 1; y < h - 2; y += 2) {
    for (let x = 1; x < w - 2; x += 2) {
      const i = (y * w + x) * 4;
      const l = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
      const r = data[i + 8] * 0.299 + data[i + 9] * 0.587 + data[i + 10] * 0.114;
      const d = data[i + w * 8] * 0.299 + data[i + w * 8 + 1] * 0.587 + data[i + w * 8 + 2] * 0.114;
      energy += Math.abs(l - r) + Math.abs(l - d);
    }
  }

  return energy / (w * h);
}

/**
 * Offer the seller a handful of good frames instead of a slider.
 *
 * Scrubbing a video with a range input on a phone is fiddly and usually lands
 * on a blurred frame mid-pan. Sampling widely, scoring for sharpness and
 * showing the best few as tappable thumbnails turns a fine-motor task into one
 * tap — and the options are all frames worth using.
 *
 * @returns {Promise<{time:number, url:string, score:number}[]>}
 */
export async function candidateFrames(video, { sample = 12, keep = 6, width = 160, ratio = 4 / 3 } = {}) {
  const duration = durationOf(video) || 1;
  const h = Math.round(width * ratio);

  const probe = document.createElement('canvas');
  probe.width = 64;
  probe.height = Math.round(64 * ratio);
  const pctx = probe.getContext('2d', { alpha: false, willReadFrequently: true });

  const scored = [];

  // Skip the very start and end: the first moments are usually the phone still
  // settling, and the last are the hand reaching for the stop button.
  for (let i = 0; i < sample; i += 1) {
    const t = duration * (0.06 + (0.88 * i) / (sample - 1));
    await seek(video, t);

    pctx.drawImage(video, 0, 0, probe.width, probe.height);
    scored.push({ time: t, score: sharpness(pctx, probe.width, probe.height) });
  }

  // Best few, but spread across the clip — six near-identical frames from the
  // same second is not a choice.
  const minGap = duration / (keep * 2);
  const chosen = [];

  for (const cand of [...scored].sort((a, b) => b.score - a.score)) {
    if (chosen.every((c) => Math.abs(c.time - cand.time) >= minGap)) chosen.push(cand);
    if (chosen.length === keep) break;
  }

  chosen.sort((a, b) => a.time - b.time);

  // Render the ones we kept at thumbnail size.
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });

  const out = [];
  for (const c of chosen) {
    await seek(video, c.time);
    drawCover(ctx, video, width, h);
    out.push({ time: c.time, url: canvas.toDataURL('image/webp', 0.7), score: c.score });
  }

  return out;
}
