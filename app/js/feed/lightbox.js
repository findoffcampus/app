/**
 * Listing lightbox.
 *
 * Tapping a card lifts it out of the grid: the background blurs, the card grows
 * a little, and the video plays properly with sound. It is deliberately NOT
 * full screen — the point is that you are still in the grid, one step away from
 * carrying on browsing, which is what makes scanning feel fast.
 *
 * Also reachable as `#listing/<id>`, so a listing can be linked and shared.
 */

import { resolveMedia, ownMedia } from '../core/media.js';
import { attachSource, detachSource, play, pause } from './player.js';
import { isSaved, toggleSaved } from '../core/saved.js';

const NGN = new Intl.NumberFormat('en-NG');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function priceLabel(l) {
  const n = NGN.format(l.price);
  return l.priceUnit === 'year' ? `₦${n} / yr` : `₦${n}`;
}

const CONDITION = { 'new': 'New', 'fairly-used': 'Fairly used', 'used': 'Used' };

const CATEGORY = {
  electronics: 'Electronics', appliances: 'Appliances', furniture: 'Furniture',
  books: 'Books', fashion: 'Fashion', housing: 'Housing',
  roommate: 'Roommate', other: 'Other',
};

/** "3 days ago" — buyers care how stale a listing is, not its timestamp. */
function ago(ts) {
  if (!ts) return '';
  const mins = Math.floor((Date.now() - ts) / 60000);
  if (mins < 60) return mins <= 1 ? 'just now' : `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
  const days = Math.floor(hrs / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

const num = (n) => (Number.isFinite(n) ? NGN.format(n) : '0');

/**
 * The whole spec table, exactly as the seller approved it.
 *
 * This used to render four fixed rows — condition, category, location, views —
 * and silently drop `listing.specs`, which is the table the seller actually
 * built in the studio and signed off on. So a laptop listed with processor,
 * generation, RAM and storage arrived here as "Fairly used, Electronics".
 * Everything the seller took the trouble to write was thrown away at the one
 * moment a buyer was ready to read it.
 *
 * Order is deliberate: the facts the marketplace itself knows come first and
 * are always present, so the table has a consistent spine, and the seller's own
 * rows follow in the order they arranged them.
 *
 * `specs_reviewed` is the gate. An unreviewed table is a model's guess and is
 * never shown as fact — the seller's own sentence is shown instead, and it is
 * always shown, because it is the only part we know is truly theirs.
 */
function specRows(l) {
  const rows = [];

  if (l.condition) rows.push(['Condition', CONDITION[l.condition] ?? l.condition]);
  rows.push(['Category', CATEGORY[l.category] ?? l.category]);
  if (l.area) rows.push(['Location', l.area]);

  if (l.specsReviewed && Array.isArray(l.specs)) {
    for (const r of l.specs.slice(0, 14)) {
      const label = String(r?.label ?? '').trim();
      const value = String(r?.value ?? '').trim();
      // A row with only one half is noise; the studio allows blanks while
      // editing and there is no reason to carry them through to a buyer.
      if (label && value) rows.push([label, value]);
    }
  }

  return rows;
}

export function createLightbox(host) {
  const el = document.createElement('div');
  el.className = 'lb';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.hidden = true;
  host.appendChild(el);

  let current = null;
  let onContact = null;

  function close() {
    if (!current) return;

    const v = el.querySelector('.lb-video');
    if (v) { pause(v); detachSource(v); }

    el.classList.remove('is-open');
    current = null;

    // Wait for the transition before hiding, so it animates out.
    setTimeout(() => { if (!current) { el.hidden = true; el.innerHTML = ''; } }, 220);

    if (location.hash.startsWith('#listing/')) {
      history.replaceState(null, '', location.pathname + location.search);
    }
  }

  function open(listing, opts = {}) {
    current = listing;
    onContact = opts.onContact ?? null;

    // Our own cut poster first — 5 KB and already the right shape. Bunny's
    // thumbnail is the fallback.
    const poster = ownMedia(listing).poster
      ?? resolveMedia(listing.media, { posterWidth: 720 }).poster;
    const initial = (listing.seller || '?').trim().charAt(0).toUpperCase();

    el.innerHTML = `
      <div class="lb-backdrop" data-close></div>

      <div class="lb-card" role="document">
        <button class="lb-close" data-close aria-label="Close">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
               stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>

        <div class="lb-media">
          <img class="lb-poster" src="${poster}" alt="" decoding="async">
          <video class="lb-video" playsinline loop preload="none"></video>
        </div>

        <div class="lb-body">
          <div class="lb-row">
            <span class="lb-place">${esc(listing.title || listing.area)}</span>
            <span class="lb-price u-num">${esc(priceLabel(listing))}</span>
          </div>

          <div class="lb-seller">
            <span class="lb-avatar">${esc(initial)}</span>
            <span class="lb-name">${esc(listing.seller)}</span>
            ${listing.verified ? '<span class="lb-seal">✓</span>' : ''}
            <span class="lb-posted">${esc(ago(listing.createdAt))} · ${num(listing.viewCount)} views</span>
          </div>

          ${listing.description ? `
            <p class="lb-desc">${esc(listing.description)}</p>` : ''}

          <dl class="lb-specs">
            ${specRows(listing).map(([k, v]) => `
              <div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>
            `).join('')}
          </dl>

          ${listing.tags?.length ? `
            <div class="lb-tags">
              ${listing.tags.slice(0, 8).map((t) => `<span class="lb-tag">${esc(t)}</span>`).join('')}
            </div>` : ''}

        </div>

        <!-- Pinned. The primary action can never sit below a scroll. -->
        <div class="lb-actions">
          <button class="lb-save${isSaved(listing.id) ? ' is-on' : ''}" data-save
                  aria-pressed="${isSaved(listing.id)}" aria-label="Save to loves">
            <svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true">
              <path d="M12 21s-7.9-4.9-9.9-9.2C.6 8.6 2.3 5 5.9 5c2 0 3.4 1.1 4.1 2.1.3.4.9.4 1.2 0C11.9 6.1 13.3 5 15.3 5c3.6 0 5.3 3.6 3.8 6.8C17.1 16.1 12 21 12 21z"/>
            </svg>
          </button>
          <button class="lb-cta" data-contact ${listing.status === 'sold' ? 'disabled' : ''}>
            ${listing.status === 'sold' ? 'Sold out' : 'Message seller'}
          </button>
        </div>
      </div>
    `;

    el.hidden = false;
    // Force a frame so the opening transition actually runs.
    requestAnimationFrame(() => el.classList.add('is-open'));

    /* Drop the "more below" fade once there is nothing more below — including
       the case where the table was short enough to fit all along. */
    const body = el.querySelector('.lb-body');
    const atEnd = () => body.classList.toggle(
      'is-ended', body.scrollTop + body.clientHeight >= body.scrollHeight - 2,
    );
    body.addEventListener('scroll', atEnd, { passive: true });
    requestAnimationFrame(atEnd);

    const video = el.querySelector('.lb-video');
    video.muted = true;                        // a marketplace does not need audio
    attachSource(video, listing.media).then(() => {
      if (current === listing) play(video);
    });

    history.replaceState(null, '', `#listing/${listing.id}`);
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();

    const saveBtn = e.target.closest('[data-save]');
    if (saveBtn && current) {
      const on = toggleSaved(current.id);
      saveBtn.classList.toggle('is-on', on);
      saveBtn.setAttribute('aria-pressed', String(on));
      return;
    }

    if (e.target.closest('[data-contact]') && current) onContact?.(current);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && current) close();
  });

  return { open, close, isOpen: () => !!current };
}
