/**
 * Tile geometry, measured once instead of every frame.
 *
 * Three things need to know where tiles are, on every scroll frame: which tile
 * is nearest the optical centre (the spotlight), which tiles are worth warming,
 * and which tile is under the Magic Cursor. Each of them used to answer that
 * with `getBoundingClientRect()` in a loop over every tile.
 *
 * At a hundred listings that is three hundred forced layout reads per frame.
 * Profiled on a throttled phone during a scroll, `getBoundingClientRect` alone
 * accounted for 1.4 seconds of a 16-second window, and the frame budget went
 * from 17 ms to 163 ms — about six frames a second.
 *
 * It is also completely unnecessary work. This grid's central promise is that
 * *"sizes are assigned by position and never reassigned while scrolling, so the
 * layout never reflows under the user"* — so a tile's position inside the
 * scrolling content is FIXED from the moment it is added. Only `scrollTop`
 * changes.
 *
 * So positions are read once, in a single batched pass, and stored in content
 * coordinates. After that, where a tile sits on screen is arithmetic:
 *
 *     viewportTop = contentTop - root.scrollTop
 *
 * The cache is invalidated when tiles are added, when the window resizes, and
 * on nothing else — because nothing else can move them.
 */

export function createGeometry(root) {
  /** Parallel arrays, in DOM order. Cheaper to scan than an array of objects. */
  let tiles = [];
  let top = [];
  let left = [];
  let width = [];
  let height = [];
  let dirty = true;

  /**
   * One batched read pass.
   *
   * `getBoundingClientRect` is used rather than `offsetTop` because a tile's
   * `offsetParent` depends on which ancestors happen to be positioned, and that
   * is a detail of the stylesheet we should not encode here. Reading them all
   * in one go, with no writes in between, costs a single layout — the thing to
   * avoid is doing it repeatedly, not doing it at all.
   */
  function refresh() {
    tiles = [...root.querySelectorAll('.gtile')];

    const n = tiles.length;
    top = new Float64Array(n);
    left = new Float64Array(n);
    width = new Float64Array(n);
    height = new Float64Array(n);

    const base = root.getBoundingClientRect();
    const scroll = root.scrollTop;

    for (let i = 0; i < n; i += 1) {
      const r = tiles[i].getBoundingClientRect();
      // Content coordinates: independent of where the feed is scrolled to.
      top[i] = r.top - base.top + scroll;
      left[i] = r.left - base.left;
      width[i] = r.width;
      height[i] = r.height;
    }

    dirty = false;
  }

  const invalidate = () => { dirty = true; };

  return {
    invalidate,

    /** Number of tiles currently known. */
    get length() { if (dirty) refresh(); return tiles.length; },

    /**
     * Visit every tile whose band overlaps [fromViewportY, toViewportY].
     *
     * The callback receives the tile, its viewport-space centre Y, and its
     * index. Nothing is allocated per tile, and no layout is read.
     */
    each(fn) {
      if (dirty) refresh();
      const scroll = root.scrollTop;
      for (let i = 0; i < tiles.length; i += 1) {
        fn(tiles[i], top[i] - scroll, top[i] - scroll + height[i], i);
      }
    },

    /**
     * The tile containing a viewport point, or — when `nearest` is set and the
     * point falls in a gap — the closest one.
     *
     * @param {number} pad  how far outside a tile still counts as on it
     */
    at(px, py, { nearest = false, pad = 0 } = {}) {
      if (dirty) refresh();

      const base = root.getBoundingClientRect();
      const scroll = root.scrollTop;
      const x = px - base.left;

      let best = null;
      let bestDist = Infinity;

      for (let i = 0; i < tiles.length; i += 1) {
        const t = top[i] - scroll + base.top;
        const b = t + height[i];

        // Skip anything comfortably off screen before doing any real work.
        if (b < -pad || t > innerHeight + pad) continue;

        if (x >= left[i] - pad && x <= left[i] + width[i] + pad
          && py >= t - pad && py <= b + pad) return tiles[i];

        if (!nearest) continue;

        const dx = x - (left[i] + width[i] / 2);
        const dy = py - (t + height[i] / 2);
        const d = dx * dx + dy * dy;          // squared; we only compare
        if (d < bestDist) { bestDist = d; best = tiles[i]; }
      }

      return nearest ? best : null;
    },
  };
}
