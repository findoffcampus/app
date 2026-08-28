/**
 * Entry point.
 *
 * One browsing surface: the masonry grid. Tapping a card opens it in a
 * lightbox — background blurs, the card grows a little, the video plays with
 * sound — rather than replacing the app with a full-screen player. You stay one
 * step from the grid, which is what keeps scanning fast.
 */

import { mountGrid } from './feed/grid.js';
import { createLightbox } from './feed/lightbox.js';
import { releaseHead } from './feed/player.js';
import { mountServicesShell } from './services/shell.js';
import { mountProfile } from './ui/profile.js';
import { mountSellerNudge } from './ui/seller-nudge.js';
import { currentUser, rpc } from './core/supabase.js';
import { toInternational } from './core/phone.js';
import { initAuth, stashReferral } from './core/auth.js';
import { mountStudio } from './studio/studio.js';
import { listListings } from './data/source.js';

function boot() {
  /* Before anything else: an invite link lands on a signed-out visitor, and the
     Google round trip would take `?ref=` with it. Stash it now, spend it after
     they have an account. */
  stashReferral();

  const gridRoot = document.getElementById('grid');
  const frame = document.getElementById('frame');
  if (!gridRoot || !frame) return;

  const lightbox = createLightbox(frame);

  function openListing(listing) {
    // Hand the decoder over. The grid's shared video would otherwise keep
    // streaming behind the backdrop — invisible, but still costing a decoder,
    // battery and the user's data while they read the specs.
    releaseHead();

    lightbox.open(listing, { onContact: contactSeller });
  }

  /**
   * Contacting a seller.
   *
   * THIS is the sign-in gate, and deliberately the only one on the buying side.
   * Browsing, searching, opening a listing and the student tools all stay open
   * — a wall in front of those would cost us the people who have not yet been
   * given a reason to trust the app. Here the user has a reason, and it is also
   * the only point where an account buys us something real: an anonymous lead
   * cannot be deduplicated, so "unique leads" would otherwise be a number we
   * invented rather than measured.
   *
   * The seller's phone number arrives as part of recording the lead — it is
   * never in the feed payload, so numbers cannot be harvested without leaving
   * an attributable trail.
   */
  async function contactSeller(l) {
    if (!currentUser()) {
      profile.open();
      return;
    }

    try {
      const [res] = await rpc('record_lead', { p_listing_id: l.id }) ?? [];
      if (!res) throw new Error('Could not reach the seller just now.');

      /* Two very different failures used to produce the same message.
         `whatsapp` MISSING as a key means the deployed `record_lead` predates
         migration 0020 and does not return a contact at all — that is our bug,
         not the seller's, and blaming the seller for it sent us hunting the
         wrong thing for an afternoon. `whatsapp` present but empty is the
         genuine case. */
      if (!('whatsapp' in res)) {
        console.error('record_lead returned no contact column — apply migration 0020', res);
        alert('Messaging is not set up correctly on our side. Please tell us — '
            + 'this is our bug, not the seller’s.');
        return;
      }

      if (!res.whatsapp) {
        alert(`${res.seller_name ?? 'This seller'} has not added a WhatsApp number yet.`);
        return;
      }

      const text = encodeURIComponent(
        `Hi${res.seller_name ? ` ${res.seller_name}` : ''}, `
        + `is "${res.title ?? l.title}" still available? (via FindOffCampus)`,
      );
      /* Normalised here as well as on save: numbers stored before the profile
         field existed, or edited straight in the database, would otherwise
         build a wa.me link that WhatsApp rejects as invalid. */
      const number = toInternational(res.whatsapp);
      if (!number) {
        alert('That seller’s number looks wrong. Please report this listing.');
        return;
      }

      // Opened in a new tab rather than navigating away: coming "back" from
      // WhatsApp on Android otherwise reloads the feed and loses their place.
      window.open(`https://wa.me/${number}?text=${text}`, '_blank', 'noopener');
    } catch (err) {
      alert(err.message ?? 'Could not reach the seller just now.');
    }
  }

  const grid = mountGrid(gridRoot, {
    onOpen: openListing,
    statusHost: document.getElementById('qcount'),
  });

  /* --- search: instant, no debounce -----------------------------------
     The catalogue lives on the device, so there is nothing to wait for and
     nothing to throttle. Debouncing here would add lag to hide latency that
     does not exist. */
  const box = document.getElementById('q');
  const clear = document.getElementById('qclear');

  if (box) {
    // A search is shareable: ?q=mattress opens straight into those results.
    const initial = new URLSearchParams(location.search).get('q');
    if (initial) {
      box.value = initial;
      grid.setQuery(initial);
      clear.hidden = false;
    }

    box.addEventListener('input', () => {
      grid.setQuery(box.value);
      clear.hidden = box.value.length === 0;
    });

    box.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { box.value = ''; grid.setQuery(''); clear.hidden = true; box.blur(); }
    });

    clear?.addEventListener('click', () => {
      box.value = '';
      grid.setQuery('');
      clear.hidden = true;
      box.focus();
    });
  }

  // Deep link: #listing/<id> opens that listing directly, so a card can be shared.
  async function openFromHash() {
    const m = location.hash.match(/^#listing\/(.+)$/);
    if (!m) return;
    const { items } = await listListings({ offset: 0, limit: 500 });
    const found = items.find((l) => String(l.id) === m[1]);
    if (found) openListing(found);
  }

  window.addEventListener('hashchange', openFromHash);
  openFromHash();

  // The services app: a sliding panel on phones, a docked pane on desktop.
  mountServicesShell(frame, gridRoot);

  // Identity. Completes a Google redirect if we are returning from one, then
  // loads the profile and tops up the daily credit grant.
  /* The account tab now opens a full profile page rather than a small sheet.
     Signed OUT it still renders as the one-button card it always was — the
     easy sign-in was worth keeping — and only becomes a page once there is
     something to show. */
  const profile = mountProfile(frame, { onOpenListing: openListing });
  document.querySelector('[data-tab="account"]')
    ?.addEventListener('click', () => profile.open());

  /* The heart in the tab bar.
     Saved now lives on the profile page, which left this tab with nothing to
     do. Rather than drop it and leave a sparse three-tab bar, it opens the
     profile straight onto the Saved tab — a heart in a tab bar already means
     "the things I kept" to everybody, and this makes it one tap instead of
     two. */
  document.querySelector('[data-tab="saved"]')
    ?.addEventListener('click', () => profile.open('saved'));

  /* The reminder for sellers nobody can contact. Above the grid rather than
     inside it, so it does not take a card's place — and it removes itself the
     moment a number is saved. */
  mountSellerNudge(document.querySelector('.market'), {
    onFix: () => profile.open('listings'),
  });

  // The capture studio. Mounted with the app rather than lazily: a seller who
  // taps Sell and waits assumes it is broken.
  const studio = mountStudio(frame);
  document.querySelector('[data-tab="sell"]')
    ?.addEventListener('click', () => studio.open());

  // The studio shows its own success screen, so a reload here would wipe it and
  // make a working publish look like the listing vanished.
  window.addEventListener('listing:published', () => {
    document.dispatchEvent(new CustomEvent('feed:refresh'));
  });

  initAuth().catch((err) => console.error('auth init failed:', err));

  // ?debug=layout dumps real measured geometry into the DOM so a headless
  // render can be inspected without a devtools session.
  if (new URLSearchParams(location.search).get('debug') === 'layout') {
    setTimeout(() => {
      const rows = [];
      const w = (sel) => { const e = document.querySelector(sel); if (!e) return sel + ' MISSING';
        const r = e.getBoundingClientRect();
        return sel + ' x=' + r.left.toFixed(0) + ' w=' + r.width.toFixed(0) + ' scrollW=' + e.scrollWidth; };
      rows.push('viewport=' + window.innerWidth);
      ['.app', '.app-frame', '.pane-video', '.app-main', '.market', '.grid', '.app-tabbar', '.panel']
        .forEach((sel) => rows.push(w(sel)));
      const chips = gridRoot.querySelector('.grid-chips');
      const cs = getComputedStyle(gridRoot);
      rows.push(`grid template-rows=${cs.gridTemplateRows}`);
      rows.push(`grid auto-rows=${cs.gridAutoRows} flow=${cs.gridAutoFlow}`);
      if (chips) {
        const r = chips.getBoundingClientRect();
        const c = getComputedStyle(chips);
        rows.push(`chips rect top=${r.top.toFixed(0)} h=${r.height.toFixed(0)} pos=${c.position} gridRow=${c.gridRow} gridCol=${c.gridColumn}`);
      }
      [...gridRoot.querySelectorAll('.gtile')].slice(0, 4).forEach((t, i) => {
        const r = t.getBoundingClientRect();
        rows.push(`tile${i} ${t.dataset.size} top=${r.top.toFixed(0)} h=${r.height.toFixed(0)} gridRow=${getComputedStyle(t).gridRow}`);
      });
      const pre = document.createElement('pre');
      pre.id = 'dbg';
      pre.textContent = rows.join(String.fromCharCode(10));
      document.body.appendChild(pre);
    }, 2500);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
