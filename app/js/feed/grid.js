/**
 * Marketplace — intertwined two-column masonry.
 *
 * Four deliberate card heights (short / medium / tall / featured) laid out so
 * the columns interlock rather than forming rigid rows: a tall card on one side
 * meets a short on the other, then the relationship inverts. Roughly 7 listings
 * are visible before scrolling.
 *
 * Sizes are assigned BY POSITION and never reassigned while scrolling, so the
 * layout never reflows under the user. Only playback moves.
 *
 * Video budget, measured against real footage: poster ~10 KB, full clip ~5 MB,
 * animated GIF/WebP 660 KB–2.2 MB. So: poster frames everywhere, exactly one
 * decoder in flight, and that one goes to whichever large card is most central.
 * Hold any card to borrow the decoder for it.
 */

import { listListings, loadCatalogue } from '../data/source.js';
import { buildIndex, search as runSearch } from '../search/index.js';
import { isSaved } from '../core/saved.js';
import { rankFilters, record as recordUse, togglePin, pinnedFilter } from '../search/trending.js';
import { resolveMedia, ownMedia } from '../core/media.js';
import { attachSource, detachSource, play, pause } from './player.js';

const NGN = new Intl.NumberFormat('en-NG');
const HOLD_MS = 260;
const HOLD_MOVE_CANCEL = 10;
const NEW_WINDOW_MS = 48 * 60 * 60 * 1000;

/**
 * Card size pattern — deterministic, so the composition reads as designed
 * rather than random, and never changes under the user as they scroll.
 *
 * The cycle is deliberately not symmetrical: a tall card on the left meets a
 * short on the right, then the relationship inverts, which is what makes the
 * two columns interlock instead of forming rows. `grid-auto-flow: dense` packs
 * the leftovers so there are no holes.
 */
const SIZE_CYCLE = [
  'featured', 'short',
  'short',    'tall',
  'medium',   'medium',
  'tall',     'short',
];

const sizeFor = (i) => SIZE_CYCLE[i % SIZE_CYCLE.length];

/** Only the larger cards are worth spending the decoder on. */
const PLAYABLE = new Set(['featured', 'tall']);

/* A student marketplace, not a property portal. Housing is one category. */
const CATEGORIES = [
  { id: null, label: 'All' },
  { id: 'electronics', label: 'Electronics' },
  { id: 'appliances', label: 'Appliances' },
  { id: 'furniture', label: 'Furniture' },
  { id: 'books', label: 'Books' },
  { id: 'fashion', label: 'Fashion' },
  { id: 'housing', label: 'Housing' },
  { id: 'roommate', label: 'Roommates' },
  { id: 'other', label: 'Other' },
];

const CONDITION_LABEL = { 'new': 'New', 'fairly-used': 'Fairly used', 'used': 'Used' };

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

const isBumped = (l) => l.bumpedUntil && new Date(l.bumpedUntil) > new Date();

function priceLabel(l) {
  const n = NGN.format(l.price);
  return l.priceUnit === 'year' ? `₦${n}/yr` : `₦${n}`;
}

const EYE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/>
  <circle cx="12" cy="12" r="2.6"/></svg>`;

const HEART = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
  <path d="M12 21s-7.9-4.9-9.9-9.2C.6 8.6 2.3 5 5.9 5c2 0 3.4 1.1 4.1 2.1.3.4.9.4 1.2 0C11.9 6.1 13.3 5 15.3 5c3.6 0 5.3 3.6 3.8 6.8C17.1 16.1 12 21 12 21z"/></svg>`;

/** Compact counts — 1.2k rather than 1243, which will not fit on a small card. */
function views(n) {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n < 1000) return String(n);
  return (n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '') + 'k';
}

/**
 * Exactly one status pill, ever.
 *
 * Priority matters: a sold listing is sold whatever else is true, and a bumped
 * listing is almost always also new, so showing both said nothing extra and
 * made the card look busy.
 */
function statusOf(l) {
  if (l.status === 'sold') return { key: 'sold', label: 'Sold out' };
  if (isBumped(l)) return { key: 'bumped', label: 'Bumped' };
  if (l.createdAt && Date.now() - l.createdAt < NEW_WINDOW_MS) return { key: 'new', label: 'New' };
  return null;
}

function tileHTML(l, size) {
  const big = size === 'featured' || size === 'tall';
  // Our own cut poster first — it is tile-sized and ~8 KB. The host thumbnail
  // is the fallback, and on Bunny that is 35 KB at full resolution.
  const own = ownMedia(l);
  const poster = own.poster ?? resolveMedia(l.media, { posterWidth: big ? 640 : 360 }).poster;
  const initial = (l.seller || '?').trim().charAt(0).toUpperCase();
  const st = statusOf(l);

  return `
    <article class="gtile is-loading s-${size}${l.status === 'sold' ? ' is-sold' : ''}${isSaved(l.id) ? ' is-saved' : ''}"
             data-id="${l.id}" data-size="${size}">
      <img class="gtile-poster" src="${poster}" alt="${esc(l.title || l.area)}"
           loading="lazy" decoding="async">
      <video class="gtile-video" muted loop playsinline preload="none"></video>
      <div class="gtile-sprite" data-sprite></div>

      <span class="gtile-status" data-s="${st ? st.key : ''}">${st ? st.label : ''}</span>
      <span class="gtile-price">${esc(priceLabel(l))}</span>

      <div class="gtile-body">
        <span class="gtile-title">${esc(l.title || l.area)}</span>
        <span class="gtile-meta">
          <span class="gtile-avatar">${esc(initial)}</span>
          <span class="gtile-name">${esc(l.seller)}</span>
          ${l.verified ? '<span class="gtile-seal">✓</span>' : ''}
          <span class="gtile-views">${EYE}${views(l.viewCount)}</span>
        </span>
      </div>

      <span class="gtile-heart">${HEART}</span>
    </article>
  `;
}

export function mountGrid(root, { onOpen } = {}) {
  let offset = 0;
  let loading = false;
  let exhausted = false;
  let category = null;
  let query = '';
  let index = null;          // built once, on the first keystroke

  /* Every reset bumps the generation. A load that finishes after its
     generation has been superseded throws its results away instead of
     rendering them — otherwise an in-flight page load lands on top of a fresh
     search, which is exactly what happens when someone types immediately after
     opening the app. */
  let generation = 0;

  const tiles = [];
  let liveTile = null;
  let heldTile = null;

  /* --------------------------------------------------------- chrome -- */

  // The filter bar lives outside the grid so grid row sizing cannot squash it.
  // Falls back to creating one if the host page has no slot for it.
  let chips = document.getElementById('chips');
  if (!chips) {
    chips = document.createElement('div');
    chips.className = 'grid-chips';
    root.before(chips);
  }
  /* Pill order is earned. Whatever gets searched and tapped rises to the front,
     and the counts are seeded by how much supply each category actually has so
     day one is not alphabetical noise. One pill can be pinned to stay first. */
  async function renderChips() {
    const all = await loadCatalogue();
    const supply = {};
    for (const l of all) supply[l.category] = (supply[l.category] ?? 0) + 1;

    const pin = pinnedFilter();

    chips.innerHTML = rankFilters(CATEGORIES, supply).map((c) => `
      <button class="chip${c.id === pin ? ' is-pinned' : ''}" data-cat="${c.id ?? ''}"
              aria-pressed="${c.id === category}">${esc(c.label)}</button>
    `).join('');
  }

  renderChips();

  chips.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    category = btn.dataset.cat || null;
    if (category) recordUse(category);
    chips.querySelectorAll('[data-cat]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b === btn));
    });
    reset();
  });

  /* Long-press a pill to pin it. Safe here — a pill has nothing else on hold,
     unlike a card, where a competing gesture cost the primary action latency. */
  let pinTimer = null;

  chips.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn || !btn.dataset.cat) return;
    pinTimer = setTimeout(() => {
      pinTimer = null;
      togglePin(btn.dataset.cat);
      renderChips();
      if (navigator.vibrate) navigator.vibrate(12);
    }, 450);
  });

  const cancelPin = () => { clearTimeout(pinTimer); pinTimer = null; };
  chips.addEventListener('pointerup', cancelPin);
  chips.addEventListener('pointercancel', cancelPin);
  chips.addEventListener('pointerleave', cancelPin);

  /* ----------------------------------------------- the one live tile -- */

  function setLive(tile) {
    if (tile === liveTile) return;

    if (liveTile) {
      const v = liveTile.querySelector('.gtile-video');
      pause(v);
      detachSource(v);
      v.muted = true;
      liveTile.classList.remove('is-live');
    }

    liveTile = tile;
    if (!tile) return;

    const v = tile.querySelector('.gtile-video');
    tile.classList.add('is-live');

    attachSource(v, tile._listing.media).then(() => {
      if (liveTile === tile) play(v);          // the spotlight may have moved on
    });
  }

  /**
   * Only the larger cards play, and only one at a time. The playable card
   * nearest the optical centre wins, so as you scroll the life hands off
   * between them while the layout itself stays completely still.
   */
  let ticking = false;

  function updateSpotlight() {
    if (heldTile) return;                      // a held tile owns the decoder

    const box = root.getBoundingClientRect();
    const centre = box.top + box.height * 0.45;

    let best = null;
    let bestDist = Infinity;

    for (const tile of tiles) {
      if (!PLAYABLE.has(tile.dataset.size)) continue;
      const r = tile.getBoundingClientRect();
      if (r.bottom < box.top || r.top > box.bottom) continue;
      const dist = Math.abs(r.top + r.height / 2 - centre);
      if (dist < bestDist) { bestDist = dist; best = tile; }
    }

    setLive(best);
  }

  root.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      updateSpotlight();
      if (root.scrollTop + root.clientHeight > root.scrollHeight - 600) loadMore();
    });
  }, { passive: true });

  /* ------------------------------------------------- hold to preview -- */

  let holdTimer = null;
  let holdStart = null;

  function beginHold(tile, x, y) {
    holdStart = { x, y };
    holdTimer = setTimeout(() => {
      heldTile = tile;
      setLive(null);                           // free the decoder first
      tile.classList.add('is-held');
      const v = tile.querySelector('.gtile-video');
      attachSource(v, tile._listing.media).then(() => {
        if (heldTile === tile) play(v);
      });
      if (navigator.vibrate) navigator.vibrate(8);
    }, HOLD_MS);
  }

  function endHold() {
    clearTimeout(holdTimer);
    holdTimer = null;
    holdStart = null;

    if (heldTile) {
      const v = heldTile.querySelector('.gtile-video');
      pause(v);
      detachSource(v);
      heldTile.classList.remove('is-held');
      heldTile = null;
      updateSpotlight();
    }
  }

  /**
   * Start the flipbook. Frame count and duration are inline because they differ
   * per listing, and a CSS variable inside steps() does not compute reliably.
   */
  function startSprite(tile, listing) {
    const el = tile.querySelector('[data-sprite]');
    const { sprite } = ownMedia(listing);
    const frames = listing.spriteFrames ?? 0;

    if (!el || !sprite || frames < 2) return;

    el.style.backgroundImage = `url("${sprite}")`;
    el.style.backgroundSize = `${frames * 100}% 100%`;
    el.style.animation = `gtile-flip ${(frames * 0.16).toFixed(2)}s steps(${frames}) infinite`;

    // Only reveal once the sheet has actually arrived, so a slow connection
    // shows the poster rather than an empty rectangle.
    const img = new Image();
    img.onload = () => tile.classList.add('is-animating');
    img.src = sprite;
  }

  function wire(tile, listing) {
    tile._listing = listing;
    startSprite(tile, listing);

    const img = tile.querySelector('.gtile-poster');
    const done = () => tile.classList.remove('is-loading');
    if (img.complete) done();
    else {
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    }

    tile.addEventListener('pointerdown', (e) => {
      beginHold(tile, e.clientX, e.clientY);
    });

    tile.addEventListener('pointermove', (e) => {
      if (!holdStart) return;
      if (Math.hypot(e.clientX - holdStart.x, e.clientY - holdStart.y) > HOLD_MOVE_CANCEL) {
        endHold();                             // they are scrolling, not holding
      }
    });

    /* Tap opens, immediately. Nothing is allowed to delay the primary action —
       a double-tap gesture used to force a 240ms wait here, and the latency cost
       was not worth a secondary feature. Saving lives in the detail view. */
    tile.addEventListener('pointerup', () => {
      const wasHeld = !!heldTile;
      endHold();
      if (wasHeld) return;                     // a hold is not a tap
      onOpen?.(listing, tiles.indexOf(tile));
    });

    tile.addEventListener('pointercancel', endHold);
    tile.addEventListener('pointerleave', endHold);

    tiles.push(tile);
  }

  /* --------------------------------------------------------- search -- */

  let statusEl = null;

  function showStatus(n) {
    if (!statusEl) {
      statusEl = document.createElement('p');
      statusEl.className = 'search-status';
      statusEl.setAttribute('role', 'status');
    }
    statusEl.textContent = n === 0
      ? 'No matches'
      : `${n} result${n === 1 ? '' : 's'} for “${query}”`;

    // Outside the grid, like the chips. Anything placed INSIDE inherits the
    // 8px masonry row unit, collapses, and gets covered by the first card.
    if (statusEl.parentNode !== root.parentNode) root.before(statusEl);
  }

  function clearStatus() {
    statusEl?.remove();
  }

  let recordTimer = null;

  function setQuery(text) {
    const next = text.trim();
    if (next === query) return;
    query = next;
    reset();

    // Only count a term once the user stops typing, or every prefix of
    // "mattress" would register as its own search.
    clearTimeout(recordTimer);
    if (next.length >= 3) recordTimer = setTimeout(() => recordUse(next), 900);
  }

  /* --------------------------------------------------------- paging -- */

  function reset() {
    generation += 1;
    loading = false;              // abandon anything still in flight
    setLive(null);
    endHold();
    tiles.length = 0;
    offset = 0;
    exhausted = false;
    statusEl = null;
    root.replaceChildren();
    root.scrollTop = 0;
    loadMore();
  }

  async function loadMore() {
    if (loading || exhausted) return;
    const gen = generation;
    loading = true;

    try {
      let items;
      let nextOffset;

      if (query) {
        // The whole catalogue is on the device, so a query is a local scan:
        // no request, no debounce, no spinner. Results come back complete
        // rather than paged, because a search that needs paging has failed.
        if (!index) index = buildIndex(await loadCatalogue());

        items = runSearch(index, query, {
          filter: (l) => (!category || l.category === category) && l.status !== 'sold',
        });
        nextOffset = null;
      } else {
        ({ items, nextOffset } = await listListings({ offset, category }));
      }

      if (gen !== generation) return;      // superseded while awaiting

      if (query) showStatus(items.length); else clearStatus();

      if (!items.length && !tiles.length) {
        root.insertAdjacentHTML('beforeend', query
          ? `<p class="grid-end">Nothing matches “${esc(query)}”.<br>Try a shorter word.</p>`
          : '<p class="grid-end">Nothing here yet. Try another category.</p>');
        exhausted = true;
        return;
      }

      const frag = document.createDocumentFragment();
      const pending = [];

      const base = tiles.length;
      items.forEach((l, i) => {
        const wrap = document.createElement('div');
        wrap.innerHTML = tileHTML(l, sizeFor(base + i));
        const tile = wrap.firstElementChild;
        frag.appendChild(tile);
        pending.push([tile, l]);
      });

      root.appendChild(frag);
      pending.forEach(([t, l]) => wire(t, l));

      if (nextOffset === null) {
        exhausted = true;
        if (!query) {
          root.insertAdjacentHTML('beforeend',
            '<p class="grid-end">That’s everything for now. Hold any tile to preview it.</p>');
        }
      } else {
        offset = nextOffset;
      }

      if (!liveTile) updateSpotlight();
    } catch (err) {
      console.error('Grid failed to load:', err);
      if (!tiles.length) {
        root.insertAdjacentHTML('beforeend', '<p class="grid-end">Could not load listings.</p>');
      }
    } finally {
      if (gen === generation) loading = false;
    }
  }

  loadMore();

  return {
    setQuery,
    destroy() {
      endHold();
      setLive(null);
      tiles.length = 0;
      root.innerHTML = '';
    },
  };
}
