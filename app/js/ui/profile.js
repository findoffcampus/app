/**
 * Profile — a full page, not a popup.
 *
 * It began as a small sheet because that kept signing in to one tap, and that
 * instinct was right. The sheet is kept for exactly that: SIGNED OUT is still a
 * small centred card with one button, because a wall of empty dashboard is a
 * terrible thing to show somebody who has not signed in yet.
 *
 * Once signed in there is real content — everything you have listed, how long
 * each has left, what it earned you — and a popup was the wrong container for
 * it. Signed in gets the full sheet, the same shape the studio uses.
 *
 * TWO TABS, NOT ONE MERGED LIST. Buying and selling are different intents, and
 * merging "things I saved" with "things I am selling" makes both harder to scan.
 * The owner's separate question — where liked posts live — is answered here:
 * Saved is one tab of this page rather than a screen of its own.
 */

import {
  onAccountChange, signInWithGoogle, leave, isStudent, creditBalance,
} from '../core/auth.js';
import { CONFIG } from '../core/config.js';
import { rpc } from '../core/supabase.js';
import { forDisplay } from '../core/phone.js';
import { saveWhatsapp as persistWhatsapp, currentWhatsapp } from '../core/contact.js';
import { myListings, mySaved, lifecycleOf, totalsOf } from '../data/mine.js';
import { resolveMedia } from '../core/media.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const naira = new Intl.NumberFormat('en-NG', {
  style: 'currency', currency: 'NGN', maximumFractionDigits: 0,
});

const num = new Intl.NumberFormat('en-NG');

/* resolveMedia throws on an unknown provider. One bad row must not take the
   whole page down with it — a card without a thumbnail is still usable, an
   exception mid-render is not. */
function posterOf(row) {
  try {
    return resolveMedia(
      { provider: row.media_provider, id: row.media_id },
      { posterWidth: 240 },
    ).poster;
  } catch {
    return null;
  }
}

const GOOGLE_MARK = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
  <path fill="#4285F4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7C21.7 18.9 23 15.9 23 12.3z"/>
  <path fill="#34A853" d="M12 24c3.1 0 5.7-1 7.6-2.8l-3.7-2.9c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.7H1.8v3C3.7 21.4 7.6 24 12 24z"/>
  <path fill="#FBBC05" d="M5.6 14.7a7.2 7.2 0 0 1 0-4.6v-3H1.8a12 12 0 0 0 0 10.6l3.8-3z"/>
  <path fill="#EA4335" d="M12 4.8c1.7 0 3.2.6 4.4 1.7l3.3-3.3C17.7 1.2 15.1 0 12 0 7.6 0 3.7 2.6 1.8 6.1l3.8 3C6.5 6.8 9 4.8 12 4.8z"/>
</svg>`;

/* ------------------------------------------------------------ signed out -- */

function signedOutCard() {
  return `
    <div class="pf-signin">
      <h2>Sign in</h2>
      <p>Browse and search without an account. Sign in to save listings,
         message sellers and sell your own things.</p>
      <button class="pf-google" data-signin>${GOOGLE_MARK}<span>Continue with Google</span></button>
      <p class="pf-fine">
        Selling needs a <strong>${esc(CONFIG.campus.studentDomain)}</strong> address.
        Any Google account can browse and buy.
      </p>
    </div>`;
}

/* --------------------------------------------------------------- pieces -- */

function header({ user, profile }) {
  const name = profile?.display_name ?? user.email;
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  const student = isStudent();

  return `
    <section class="pf-head">
      <span class="pf-avatar">${esc(initial)}</span>
      <div class="pf-who">
        <span class="pf-name">
          ${esc(name)}
          ${profile?.verified ? '<span class="pf-verified" title="Verified">✓</span>' : ''}
        </span>
        <span class="pf-mail">${esc(user.email)}</span>
        <span class="pf-role ${student ? 'is-ok' : ''}">
          ${student
            ? 'Verified student — you can sell'
            : `Browsing only — selling needs a ${esc(CONFIG.campus.studentDomain)} address`}
        </span>
      </div>
    </section>`;
}

/**
 * The seller's WhatsApp number.
 *
 * Without this the Message button tells every buyer the seller has no number,
 * which is the marketplace's single most important action failing silently. It
 * sits high on the page and shouts when it is empty for somebody who has
 * listings, because a seller with items up and no number is losing every lead
 * and has no way of knowing.
 */
function contactBlock(profile, hasListings) {
  const has = !!profile?.whatsapp;

  return `
    <section class="pf-contact ${has ? '' : 'is-missing'}">
      <label class="pf-contact-label" for="pf-wa">
        WhatsApp number
        ${has ? '' : '<em>buyers cannot reach you without this</em>'}
      </label>
      <div class="pf-contact-row">
        <input class="pf-input" id="pf-wa" type="tel" inputmode="tel"
               placeholder="0801 234 5678" maxlength="20"
               value="${esc(profile?.whatsapp ? forDisplay(profile.whatsapp) : '')}"
               data-wa>
        <button class="pf-save" data-wa-save>Save</button>
      </div>
      <p class="pf-contact-note" data-wa-msg>
        ${has
          ? 'Message buttons on your listings open a chat with this number.'
          : (hasListings
            ? 'You have listings up. Every buyer who taps Message is being told you have no number.'
            : 'Add this before you post — it is how buyers reach you.')}
      </p>
    </section>`;
}

function stats(totals) {
  const cells = [
    [creditBalance(), 'credits', 'gold'],
    [totals.live, 'live now', ''],
    [num.format(totals.views), 'views', ''],
    [num.format(totals.leads), 'leads', 'good'],
  ];

  return `
    <section class="pf-stats">
      ${cells.map(([v, l, tone]) => `
        <div class="pf-stat ${tone ? `is-${tone}` : ''}">
          <span class="pf-stat-v u-num">${esc(v)}</span>
          <span class="pf-stat-l">${esc(l)}</span>
        </div>`).join('')}
    </section>`;
}

/**
 * One of the seller's own listings.
 *
 * The countdown is the point of this card. A seller needs to know a listing is
 * about to drop out of the feed BEFORE it does, because afterwards the choice
 * is to pay or lose the work — and being surprised by that is what makes a
 * relist charge feel like a penalty rather than a service.
 */
function mineCard(row, price) {
  const life = lifecycleOf(row);
  const poster = posterOf(row);

  const ceiling = row.max_leads ?? null;
  const atCeiling = ceiling !== null && row.lead_count >= ceiling;

  return `
    <article class="pf-item is-${life.state}" data-id="${esc(row.id)}">
      <div class="pf-thumb">
        ${poster ? `<img src="${esc(poster)}" alt="" loading="lazy">` : ''}
      </div>

      <div class="pf-item-body">
        <div class="pf-item-top">
          <strong>${esc(row.title)}</strong>
          <span class="pf-price u-num">${naira.format(row.price)}</span>
        </div>

        <div class="pf-life ${life.urgent ? 'is-urgent' : ''}">
          <span class="pf-dot"></span>${esc(life.label)}
        </div>

        <div class="pf-item-metrics">
          <span><em>${num.format(row.view_count ?? 0)}</em> views</span>
          <span><em>${row.lead_count ?? 0}${ceiling ? `/${ceiling}` : ''}</em> leads</span>
          ${row.relist_count > 0 ? `<span>relisted <em>${row.relist_count}×</em></span>` : ''}
        </div>

        ${atCeiling ? `
          <p class="pf-hint">This listing has had all the enquiries it can take.
             Relist it to open it up again.</p>` : ''}
        ${life.hint ? `<p class="pf-hint">${esc(life.hint)}</p>` : ''}

        ${life.canRelist ? `
          <button class="pf-relist" data-relist="${esc(row.id)}">
            Relist for 7 days${price ? ` · ${price} cr` : ''}
          </button>` : ''}
      </div>
    </article>`;
}

function savedCard(row) {
  const poster = posterOf(row);

  return `
    <article class="pf-item" data-open="${esc(row.id)}">
      <div class="pf-thumb">
        ${poster ? `<img src="${esc(poster)}" alt="" loading="lazy">` : ''}
      </div>
      <div class="pf-item-body">
        <div class="pf-item-top">
          <strong>${esc(row.title)}</strong>
          <span class="pf-price u-num">${naira.format(row.price)}</span>
        </div>
        <div class="pf-item-metrics">
          <span>${esc(row.profiles?.display_name ?? 'Seller')}</span>
          ${row.status !== 'available' ? '<span class="pf-gone">no longer available</span>' : ''}
        </div>
      </div>
    </article>`;
}

/* ----------------------------------------------------------------- mount -- */

export function mountProfile(host, { onOpenListing } = {}) {
  const el = document.createElement('div');
  el.className = 'pf';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Your profile');
  host.appendChild(el);

  let state = { user: null };
  let tab = 'listings';
  let mine = [];
  let saved = [];
  let relistPrices = {};

  function shell(inner, wide) {
    el.innerHTML = `
      <div class="pf-backdrop" data-close></div>
      <div class="pf-sheet ${wide ? 'is-page' : 'is-card'}">
        <header class="pf-top">
          <span class="pf-top-title">${state.user ? 'Your profile' : 'Account'}</span>
          <button class="pf-x" data-close aria-label="Close">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
                 stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12"/>
            </svg>
          </button>
        </header>
        <div class="pf-body u-scroll">${inner}</div>
      </div>`;
  }

  function renderSignedOut() { shell(signedOutCard(), false); }

  function renderSignedIn() {
    const totals = totalsOf(mine);

    const list = tab === 'listings'
      ? (mine.length
        ? mine.map((r) => mineCard(r, relistPrices[r.card_size])).join('')
        : `<p class="pf-empty">Nothing listed yet.
             ${isStudent()
               ? 'Tap Sell to post your first item.'
               : `Selling needs a ${esc(CONFIG.campus.studentDomain)} address.`}</p>`)
      : (saved.length
        ? saved.map(savedCard).join('')
        : `<p class="pf-empty">Nothing saved yet. Tap the heart on a listing you
             want to come back to.</p>`);

    shell(`
      ${header(state)}
      ${contactBlock(state.profile, mine.length > 0)}
      ${stats(totals)}

      <nav class="pf-tabs">
        <button class="pf-tab ${tab === 'listings' ? 'is-on' : ''}" data-tab="listings">
          My listings${mine.length ? ` (${mine.length})` : ''}
        </button>
        <button class="pf-tab ${tab === 'saved' ? 'is-on' : ''}" data-tab="saved">
          Saved${saved.length ? ` (${saved.length})` : ''}
        </button>
      </nav>

      <div class="pf-list" data-list>${list}</div>

      <button class="pf-out" data-signout>Sign out</button>
    `, true);
  }

  function render() {
    if (state.user) renderSignedIn(); else renderSignedOut();
  }

  async function loadData() {
    if (!state.user) return;
    try {
      [mine, saved] = await Promise.all([myListings(), mySaved()]);
    } catch (err) {
      console.warn('profile data failed:', err);
    }

    // Relist prices, so the button can name the cost before it is tapped —
    // being charged an amount you were not shown is the fastest way to lose
    // a seller's trust.
    try {
      const sizes = [...new Set(mine.map((r) => r.card_size))];
      const prices = await Promise.all(
        sizes.map((s) => rpc('relist_price', { p_size: s }).then((c) => [s, c])),
      );
      relistPrices = Object.fromEntries(prices);
    } catch { /* the button just omits the price */ }

    /* Read the number straight from the server rather than trusting the
       profile cached at sign-in. If it was changed on another device — or if a
       save silently failed — this is where that shows up. */
    try {
      const wa = await currentWhatsapp();
      if (state.profile) state.profile.whatsapp = wa;
    } catch { /* the cached value stands */ }

    if (!el.hidden) render();
  }

  async function relist(id) {
    const row = mine.find((r) => r.id === id);
    const price = relistPrices[row?.card_size];

    if (!confirm(
      `Relist “${row?.title}” for another 7 days?\n\n`
      + (price ? `This costs ${price} credits.` : 'This costs credits.')
      + '\n\nRelisting costs more than posting: feed space is limited, and an '
      + 'item that has not sold in a week is competing with fresh listings.',
    )) return;

    const btn = el.querySelector(`[data-relist="${CSS.escape(id)}"]`);
    if (btn) { btn.disabled = true; btn.textContent = 'Relisting…'; }

    try {
      await rpc('relist_listing', { p_listing_id: id });
      await loadData();
      document.dispatchEvent(new CustomEvent('feed:refresh'));
    } catch (err) {
      if (btn) {
        btn.disabled = false;
        btn.textContent = err.message?.includes('credit')
          ? 'Not enough credits'
          : `Could not relist — ${err.message}`;
      }
    }
  }

  /** `open('saved')` lands straight on the Saved tab, for the tab-bar heart. */
  async function saveWhatsapp() {
    const input = el.querySelector('[data-wa]');
    const msg = el.querySelector('[data-wa-msg]');
    if (!input || !msg) return;

    msg.classList.remove('is-bad');
    msg.textContent = 'Saving…';

    try {
      /* Reads the number back from the server and shows THAT, so "saved" is a
         fact the seller can see rather than a claim the app makes. */
      const { stored, display } = await persistWhatsapp(input.value);

      if (state.profile) state.profile.whatsapp = stored;
      input.value = display;
      msg.textContent = `Confirmed on the server: ${display}. Buyers can reach you.`;
      el.querySelector('.pf-contact')?.classList.remove('is-missing');
    } catch (err) {
      msg.textContent = err.message;
      msg.classList.add('is-bad');
    }
  }

  function open(startTab) {
    if (startTab === 'saved' || startTab === 'listings') tab = startTab;
    render();
    el.hidden = false;
    requestAnimationFrame(() => el.classList.add('is-open'));
    loadData();
  }

  function close() {
    el.classList.remove('is-open');
    setTimeout(() => { el.hidden = true; }, 220);
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();
    if (e.target.closest('[data-signin]')) return signInWithGoogle();
    if (e.target.closest('[data-signout]')) { leave(); return close(); }

    const t = e.target.closest('[data-tab]');
    if (t) { tab = t.dataset.tab; render(); return; }

    if (e.target.closest('[data-wa-save]')) { saveWhatsapp(); return; }

    const r = e.target.closest('[data-relist]');
    if (r) { relist(r.dataset.relist); return; }

    const openCard = e.target.closest('[data-open]');
    if (openCard && onOpenListing) {
      const row = saved.find((s) => s.id === openCard.dataset.open);
      if (row) { close(); onOpenListing(row); }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.hidden) close();
  });

  onAccountChange((next) => {
    const changed = next.user?.id !== state.user?.id;
    state = next;
    if (changed) { mine = []; saved = []; }
    if (!el.hidden) { render(); if (changed) loadData(); }
  });

  return { open, close };
}
