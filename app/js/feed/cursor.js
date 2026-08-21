/**
 * The Magic Cursor.
 *
 * Playback follows a pointer instead of a tap. Nothing has to be clicked and no
 * lightbox has to open — you move, and whatever you are over starts playing.
 *
 *   desktop  a dot with a trailing ring follows the mouse. Rest it on a tile for
 *            DWELL_MS and that tile swaps from its cover frame to real video.
 *   touch    the same cursor becomes a floating puck you drag. Whatever tile is
 *            under it plays, and it SNAPS to tile centres so it never strands
 *            between two of them.
 *
 * The dwell delay is deliberate. Without it, every tile a moving pointer crosses
 * would claim the decoder in turn, which thrashes the video pipeline and makes
 * the grid feel nervous. Waiting for the pointer to settle means one decision.
 *
 * It used to be 300ms, which was the cost of loading the clip dressed up as an
 * interaction: the wait had to be long enough that we were not starting
 * downloads for tiles the pointer was merely passing over. Now that `warm.js`
 * has the opening segment in cache before the pointer arrives, the download is
 * no longer what we are waiting for — only decoder churn is. 90ms is enough to
 * tell a sweep from a stop, and short enough to read as immediate.
 *
 * `onHover` fires on CONTACT, with no delay at all, and is what starts the
 * download for a tile that was not already warm.
 */

import { createGeometry } from './geometry.js';

const DWELL_MS = 90;         // how long a rest counts as intent
const TRAIL_EASE = 0.18;     // ring lag; lower is looser
const SNAP_PADDING = 8;      // how far outside a tile still counts as on it

export function mountCursor(root, { onEnter, onLeave, onHover } = {}) {
  const isTouch = matchMedia('(hover: none)').matches;

  const el = document.createElement('div');
  el.className = `magic ${isTouch ? 'is-puck' : 'is-pointer'}`;
  el.innerHTML = '<i class="magic-ring"></i><i class="magic-dot"></i>';
  el.hidden = !isTouch;                     // the puck is always visible
  document.body.appendChild(el);

  let x = 0, y = 0;                          // where the pointer is
  let rx = 0, ry = 0;                        // where the ring has caught up to
  let raf = null;
  let dwell = null;
  let active = null;
  let hovered = null;         // last tile the pointer touched, warmed or not
  let dragging = false;       // touch only; read by the scroll handler too

  /* --------------------------------------------------------- rendering -- */

  function frame() {
    rx += (x - rx) * TRAIL_EASE;
    ry += (y - ry) * TRAIL_EASE;

    el.style.setProperty('--x', `${x}px`);
    el.style.setProperty('--y', `${y}px`);
    el.style.setProperty('--rx', `${rx}px`);
    el.style.setProperty('--ry', `${ry}px`);

    // Keep easing while the ring is still catching up.
    if (Math.abs(x - rx) > 0.4 || Math.abs(y - ry) > 0.4) {
      raf = requestAnimationFrame(frame);
    } else {
      raf = null;
    }
  }

  function move(nx, ny) {
    x = nx; y = ny;
    if (!raf) raf = requestAnimationFrame(frame);
  }

  /* ------------------------------------------------------------ targets -- */

  /* ---------------------------------------------------------- geometry --
     The hit test is done against cached tile rectangles rather than with
     `document.elementFromPoint`, which CANNOT work for the puck.

     The puck has to be `pointer-events: auto` to be grabbable at all, so its
     own dot — seven pixels, centred exactly on the point being tested — is
     what `elementFromPoint` returns. Measured at rest:

         elementFromPoint(x, y)  ->  i.magic-dot
         .closest('.gtile')      ->  null

     It only appeared to work while a finger was moving, because the dot is
     eased on a rAF and lags a frame behind the touch. `drop()` then tested at
     exactly the moment it caught up, so whether a drop landed on anything was
     a race — which is why a long jump would land on nothing and the next drag
     would appear to fix it.

     Geometry has none of that, and costs less: `elementFromPoint` hit-tests
     the whole document, and across one long drag on a throttled phone that was
     74 ms of main thread. `geometry.js` measures the tiles once and answers
     from arithmetic after that. */

  const geo = createGeometry(root);
  const invalidate = () => geo.invalidate();

  /**
   * The tile at a point.
   *
   * @param {boolean} nearest  when nothing contains the point, fall back to the
   *   closest tile instead of returning null. The puck is a physical object the
   *   user has put somewhere and must always be ON something — dropping it in
   *   the gutter between the two columns used to strand it, leaving the feed
   *   playing a different card from the one under the puck. A mouse pointer is
   *   not a physical object, so on desktop a gap genuinely means "nothing".
   */
  const tileAt = (px, py, nearest = false) =>
    geo.at(px, py, { nearest, pad: SNAP_PADDING });

  /**
   * Hand the decoder from one tile to another.
   *
   * `onLeave` fires ONLY when the cursor genuinely releases to nothing. On a
   * handover it used to fire as well, and the grid answers it by restarting
   * whichever tile is nearest the optical centre — so every tile-to-tile move
   * started a clip nobody asked for and then immediately started the real one.
   * Measured on one long drag: five reparents of the shared <video> and five
   * source switches, for a gesture that crossed two tiles. That churn is what
   * made a jump read as "the old one didn't stop and the new one didn't start".
   */
  function claim(tile) {
    if (tile === active) return;

    const prev = active;
    active = tile;

    prev?.classList.remove('is-cursor');

    if (tile) {
      tile.classList.add('is-cursor');
      el.classList.add('is-locked');
      onEnter?.(tile);
    } else {
      el.classList.remove('is-locked');
      if (prev) onLeave?.(prev);
    }
  }

  /** Wait for the pointer to settle before spending a decoder on a tile. */
  function considerAt(px, py) {
    const tile = tileAt(px, py, isTouch);

    // Contact is worth acting on immediately even when the dwell has not
    // elapsed: fetching bytes is cheap and cancellable, claiming the single
    // decoder is neither. So warming starts here and playback waits.
    if (tile !== hovered) {
      hovered = tile;
      if (tile) onHover?.(tile);
    }

    if (tile === active) return;

    clearTimeout(dwell);

    if (!tile) {
      claim(null);
      return;
    }

    dwell = setTimeout(() => claim(tile), DWELL_MS);
  }

  /* --------------------------------------------------------- scrolling -- */

  /**
   * Scrolling moves tiles under a stationary pointer, so whatever is under the
   * cursor has changed — but the geometry cache does NOT need rebuilding, and
   * this is the whole reason it is stored in content coordinates. Scrolling
   * changes `scrollTop`, not where a tile sits inside the feed.
   *
   * Invalidating here instead put a full re-measure of every tile on every
   * scroll frame, which is worse than the DOM hit test it replaced: profiled at
   * a hundred tiles it cost 1.4 seconds of `getBoundingClientRect` across a
   * sixteen-second scroll and dropped the feed to about six frames a second.
   *
   * Coalesced to one animation frame, because a scroll fires far more often
   * than the screen updates.
   */
  let scrollPending = false;

  function onScroll() {
    if (scrollPending || dragging) return;
    scrollPending = true;
    requestAnimationFrame(() => {
      scrollPending = false;
      considerAt(x, y);
    });
  }

  /* Rows arriving from the next page shift nothing that is already on screen,
     but they do add tiles the pointer can now be over. */
  root.addEventListener('gridready', invalidate);
  addEventListener('resize', invalidate, { passive: true });

  /* ------------------------------------------------------------ desktop -- */

  if (!isTouch) {
    root.addEventListener('pointerenter', () => { el.hidden = false; });

    root.addEventListener('pointerleave', () => {
      el.hidden = true;
      clearTimeout(dwell);
      hovered = null;
      claim(null);
    });

    root.addEventListener('pointermove', (e) => {
      move(e.clientX, e.clientY);
      considerAt(e.clientX, e.clientY);
    }, { passive: true });

    // A scroll moves tiles under a stationary pointer, so re-check.
    root.addEventListener('scroll', onScroll, { passive: true });
  }

  /* -------------------------------------------------------------- touch -- */

  if (isTouch) {
    // Park it low and right, where a thumb already rests.
    const box = root.getBoundingClientRect();
    move(box.right - 64, box.bottom - 140);

    /* The puck claims whatever it is parked on as soon as there is something
       to claim — see `refresh()` below, which the grid calls once its first
       page has rendered. Without that the puck sits over one card while the
       automatic spotlight plays a different one, and the whole premise — that
       what is under the puck is what plays — is broken before the user has
       touched anything. It cannot happen here because no tiles exist yet. */

    el.addEventListener('pointerdown', (e) => {
      dragging = true;
      el.setPointerCapture(e.pointerId);
      el.classList.add('is-dragging');
      e.preventDefault();
    });

    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      move(e.clientX, e.clientY);
      considerAt(e.clientX, e.clientY);
    });

    function drop(e) {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('is-dragging');
      if (e.pointerId != null && el.hasPointerCapture?.(e.pointerId)) {
        el.releasePointerCapture(e.pointerId);
      }

      /* Snap to the tile it landed on, so it never sits in a gap.
         `nearest` is what makes that promise true: a drop between the two
         columns used to find nothing, claim nothing, and leave the feed
         playing whichever card happened to be nearest the optical centre —
         a different card from the one the user had just put the puck on. */
      const tile = tileAt(x, y, true);
      if (!tile) return;

      const r = tile.getBoundingClientRect();
      move(r.left + r.width / 2, r.top + r.height / 2);
      clearTimeout(dwell);
      claim(tile);
    }

    el.addEventListener('pointerup', drop);
    el.addEventListener('pointercancel', drop);

    // The grid scrolls beneath a parked puck; whatever arrives under it plays.
    root.addEventListener('scroll', onScroll, { passive: true });
  }

  return {
    get tile() { return active; },

    /**
     * Move the puck onto a tile and give that tile the decoder.
     *
     * The grid calls this once its first page has rendered, with whichever
     * tile the automatic spotlight chose. Two things were wrong without it:
     * the puck sat over one card while a different one played, which
     * contradicts the entire premise that what is under the puck is what
     * plays; and parking it at a fixed corner meant it landed on whatever
     * happened to be bottom-right, usually a half-scrolled card. Letting the
     * spotlight choose and then moving the puck there keeps the good default
     * AND keeps the two in agreement.
     *
     * Desktop ignores this — there the pointer is the user's, not ours.
     */
    parkOn(tile) {
      if (!isTouch || !tile) return;
      const r = tile.getBoundingClientRect();
      move(r.left + r.width / 2, r.top + r.height / 2);
      clearTimeout(dwell);
      claim(tile);
    },

    release() { clearTimeout(dwell); claim(null); },
    destroy() {
      clearTimeout(dwell);
      cancelAnimationFrame(raf);
      el.remove();
    },
  };
}

/* The gutter fallback used to live here, as an exported `nearestTile`, and was
   never called from anywhere — so a drop between the two columns stranded the
   puck for as long as the feature has existed. It is now the `nearest` branch
   of `tileAt` above, which shares the same cached rectangles instead of walking
   the DOM again. */
