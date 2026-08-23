/**
 * Re-encode a partner's video file in the browser before it is uploaded.
 *
 * THE PROBLEM THIS SOLVES
 *
 * A seller's clip is constrained at the CAMERA: `capture.js` never requests an
 * audio track, caps the recording at twenty seconds with a timer, and asks for
 * 720x1280 at a fixed bitrate. None of that applies to a partner, because a
 * partner hands us a finished file — it can be two minutes of 4K with a
 * soundtrack, and Bunny will happily ingest and serve exactly that.
 *
 * Checking the duration of the chosen file and refusing it is not a fix. It
 * tells a tutorial centre to go and re-edit their advert, which they will not
 * do, and it does nothing about resolution, bitrate or audio.
 *
 * So the file is played through a canvas and re-recorded, which gives the same
 * four guarantees the camera path gets:
 *
 *   duration    the recorder is stopped by a timer at MAX_SECONDS. Whatever
 *               the source length, the output cannot exceed it.
 *   dimensions  the canvas IS the output size. A landscape 4K advert is
 *               centre-cropped into the same portrait frame a listing uses,
 *               so it sits in the feed without distorting the grid.
 *   bitrate     set on the MediaRecorder, so a needlessly heavy source cannot
 *               become a needlessly heavy stream on someone's mobile data.
 *   audio       NO AUDIO TRACK IS EVER ADDED. Stripping sound is not a step
 *               here; there is simply nothing to strip, which is the only
 *               version of that guarantee that cannot be got wrong.
 *
 * It runs in real time, because `captureStream` follows playback — a 20-second
 * output takes 20 seconds to produce. That is fine for an admin adding a
 * partner once, and the caller is given progress so it does not look hung.
 */

/* Deliberately the same numbers the seller-side camera uses. If these drift,
   partner cards start looking different from listings in the same grid. */
export const MAX_SECONDS = 20;
export const OUT_WIDTH = 720;
export const OUT_HEIGHT = 1280;
const TARGET_BITRATE = 1_200_000;
const FPS = 30;

const MIME_PREFERENCE = [
  'video/mp4;codecs=avc1',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
];

function pickMime() {
  if (typeof MediaRecorder === 'undefined') return '';
  return MIME_PREFERENCE.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

export function isSupported() {
  return typeof MediaRecorder !== 'undefined'
    && typeof HTMLCanvasElement.prototype.captureStream === 'function';
}

/** Load a File into a <video> and wait until it can actually play. */
function loadVideo(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');

    v.preload = 'auto';
    v.muted = true;            // required for programmatic play()
    v.playsInline = true;
    v.src = url;

    const done = () => {
      if (!v.videoWidth) { cleanup(); reject(new Error('That file has no video track.')); return; }
      resolve({ video: v, revoke: () => URL.revokeObjectURL(url) });
    };
    const cleanup = () => URL.revokeObjectURL(url);

    v.onloadeddata = done;
    v.onerror = () => {
      cleanup();
      /* The browser could not decode it. Usually HEVC/H.265 straight off an
         iPhone, or a codec Chrome on Windows will not touch. Say what to do
         about it rather than just that it failed. */
      reject(new Error(
        'This browser cannot decode that file — it is probably H.265/HEVC '
        + '(common straight from an iPhone). Ask the partner for an MP4/H.264, '
        + 'or re-save it, then try again.',
      ));
    };
  });
}

/**
 * @param {File} file
 * @param {(fraction: number) => void} [onProgress]
 * @returns {Promise<{blob: Blob, seconds: number, mime: string}>}
 */
export async function transcodeForFeed(file, onProgress) {
  if (!isSupported()) {
    throw new Error('This browser cannot re-encode video. Use Chrome on a laptop.');
  }

  const { video, revoke } = await loadVideo(file);

  const canvas = document.createElement('canvas');
  canvas.width = OUT_WIDTH;
  canvas.height = OUT_HEIGHT;
  const ctx = canvas.getContext('2d', { alpha: false });

  /* Centre-crop, the same as the feed card's `object-fit: cover`. Letterboxing
     instead would put black bars inside a card that already has black around
     it, which reads as a broken video rather than a wide one. */
  const scale = Math.max(OUT_WIDTH / video.videoWidth, OUT_HEIGHT / video.videoHeight);
  const dw = video.videoWidth * scale;
  const dh = video.videoHeight * scale;
  const dx = (OUT_WIDTH - dw) / 2;
  const dy = (OUT_HEIGHT - dh) / 2;

  const stream = canvas.captureStream(FPS);
  const mime = pickMime();

  const recorder = new MediaRecorder(stream, {
    ...(mime ? { mimeType: mime } : {}),
    videoBitsPerSecond: TARGET_BITRATE,
  });

  const chunks = [];
  recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };

  const finished = new Promise((resolve, reject) => {
    recorder.onstop = resolve;
    recorder.onerror = (e) => reject(e.error ?? new Error('Recording failed.'));
  });

  const limit = Math.min(video.duration || MAX_SECONDS, MAX_SECONDS);
  let raf = 0;
  let stopped = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(raf);
    video.pause();
    if (recorder.state !== 'inactive') recorder.stop();
  };

  function draw() {
    if (stopped) return;
    ctx.drawImage(video, dx, dy, dw, dh);
    onProgress?.(Math.min(video.currentTime / limit, 1));
    if (video.currentTime >= limit || video.ended) { stop(); return; }
    raf = requestAnimationFrame(draw);
  }

  recorder.start();
  await video.play();
  draw();

  // Belt and braces: if playback stalls, the timer still ends the recording so
  // this cannot hang forever on a damaged file.
  const guard = setTimeout(stop, (limit + 5) * 1000);
  video.onended = stop;

  await finished;
  clearTimeout(guard);
  revoke();

  const blob = new Blob(chunks, { type: mime || 'video/webm' });
  if (blob.size < 20 * 1024) {
    throw new Error('The re-encode produced nothing usable. Try a different file.');
  }

  return { blob, seconds: Math.min(limit, MAX_SECONDS), mime: blob.type };
}
