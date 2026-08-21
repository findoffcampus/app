/**
 * Camera capture.
 *
 * Every constraint that decides cost and quality is applied HERE, before a byte
 * is uploaded — because Bunny does not transform video the way Cloudinary did,
 * and because uploading 5 MB over Nigerian mobile data is how a listing dies at
 * 90%. Constraining at capture means the seller uploads ~1–3 MB instead.
 *
 *   · audio is never requested, so there is no track to strip later and no
 *     accidental conversation recorded in someone's room
 *   · a hard 20s cap, enforced by timer, not by asking politely
 *   · 720p and a capped bitrate, which is plenty inside a 197px-wide card
 */

export const MAX_SECONDS = 20;
export const MIN_SECONDS = 2;          // below this there is nothing to encode
export const MIN_BYTES = 20 * 1024;    // a header with no frames is ~this small

const TARGET_BITRATE = 1_200_000;      // ~3 MB for a full 20s clip

/** Safari records mp4; Chrome and Android record webm. Bunny ingests both. */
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
  return !!(navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined');
}

/**
 * Open the rear camera in portrait.
 * @returns {Promise<MediaStream>}
 */
export function openCamera() {
  return navigator.mediaDevices.getUserMedia({
    // No audio track at all. This is the cheapest possible way to "remove
    // audio" — it is never captured, so it never reaches an encoder or a CDN.
    audio: false,
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 720 },
      height: { ideal: 1280 },
      frameRate: { ideal: 30, max: 30 },
    },
  });
}

/**
 * Record a clip, stopping automatically at MAX_SECONDS.
 *
 * @param {MediaStream} stream
 * @param {(elapsedMs: number) => void} [onTick]
 * @returns {{ stop: () => void, done: Promise<{blob: Blob, mime: string, ms: number}> }}
 */
export function record(stream, onTick) {
  const mime = pickMime();

  const recorder = new MediaRecorder(stream, {
    ...(mime ? { mimeType: mime } : {}),
    videoBitsPerSecond: TARGET_BITRATE,
  });

  const chunks = [];
  const startedAt = Date.now();

  let raf = null;
  let hardStop = null;

  recorder.addEventListener('dataavailable', (e) => {
    if (e.data && e.data.size) chunks.push(e.data);
  });

  const done = new Promise((resolve, reject) => {
    recorder.addEventListener('stop', () => {
      cancelAnimationFrame(raf);
      clearTimeout(hardStop);

      const blob = new Blob(chunks, { type: mime || 'video/webm' });
      const ms = Date.now() - startedAt;

      // Catch an empty or header-only recording HERE. Letting one through means
      // an upload that Bunny silently marks as failed, and a listing row
      // pointing at a video that does not exist — which is exactly what
      // happened before this check existed.
      if (blob.size < MIN_BYTES || ms < MIN_SECONDS * 1000) {
        reject(Object.assign(
          new Error(`Recording too short — hold for at least ${MIN_SECONDS} seconds.`),
          { code: 'too-short', bytes: blob.size, ms },
        ));
        return;
      }

      resolve({ blob, mime: mime || 'video/webm', ms });
    });
    recorder.addEventListener('error', reject);
  });

  function tick() {
    const elapsed = Date.now() - startedAt;
    onTick?.(Math.min(elapsed, MAX_SECONDS * 1000));
    if (recorder.state === 'recording') raf = requestAnimationFrame(tick);
  }

  recorder.start(250);                 // small timeslices survive a tab suspend
  tick();

  // The cap is a timer, not a request. A seller who keeps filming simply gets
  // the first 20 seconds.
  hardStop = setTimeout(() => {
    if (recorder.state === 'recording') recorder.stop();
  }, MAX_SECONDS * 1000);

  return {
    stop: () => { if (recorder.state === 'recording') recorder.stop(); },
    done,
  };
}

export function closeCamera(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}
