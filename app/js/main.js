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
import { mountAccount } from './ui/account.js';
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

    lightbox.open(listing, {
      onContact: (l) => {
        // Lead tracking and WhatsApp hand-off land with the marketplace phase.
        console.info('contact seller for listing', l.id);
      },
    });
  }

  const grid = mountGrid(gridRoot, { onOpen: openListing });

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
  const accountSheet = mountAccount(frame);
  document.querySelector('[data-tab="account"]')
    ?.addEventListener('click', () => accountSheet.open());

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
