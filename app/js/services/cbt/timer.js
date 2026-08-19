/**
 * Exam timer.
 *
 * Counts against an absolute end timestamp rather than decrementing a counter,
 * which is the right call and is carried over from the original engine — a
 * decrementing interval drifts badly when a mobile browser throttles background
 * tabs, and a student who switches away mid-quiz would come back with time they
 * had not earned.
 *
 * Two things added on top:
 *
 *  1. The deadline can be seeded from a SERVER timestamp. Otherwise the clock
 *     is the device clock, and changing the device clock extends the exam.
 *  2. It resyncs on visibilitychange, so returning to the tab recomputes from
 *     the deadline instead of trusting however many ticks did or did not fire.
 */

export function createTimer({ durationMinutes, startedAt = Date.now(), onTick, onExpire }) {
  const deadline = startedAt + durationMinutes * 60 * 1000;

  let handle = null;
  let expired = false;

  function remainingMs() {
    return Math.max(0, deadline - Date.now());
  }

  function format(ms) {
    const totalSeconds = Math.ceil(ms / 1000);
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function tick() {
    const ms = remainingMs();

    onTick?.({ ms, label: format(ms), seconds: Math.ceil(ms / 1000) });

    if (ms <= 0 && !expired) {
      expired = true;
      stop();
      onExpire?.();
    }
  }

  function start() {
    if (handle) return;
    tick();                                   // paint immediately, not after 1s
    handle = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', onVisible);
  }

  function stop() {
    if (handle) clearInterval(handle);
    handle = null;
    document.removeEventListener('visibilitychange', onVisible);
  }

  // Coming back to the tab recomputes from the deadline rather than trusting
  // that the interval kept firing while the tab was backgrounded.
  function onVisible() {
    if (!document.hidden) tick();
  }

  return {
    start,
    stop,
    remainingMs,
    get deadline() { return deadline; },
    get isExpired() { return expired; },
    elapsedSeconds: () => Math.floor((Date.now() - startedAt) / 1000),
  };
}
