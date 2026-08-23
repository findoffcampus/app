/**
 * Admin panel — shell, gate and routing.
 *
 * A separate entry point rather than a hidden screen inside the app. The app is
 * a video feed that a thousand students load on bad connections; none of them
 * should download the moderation table. Keeping it out here also means the
 * panel can be blocked at the edge later without touching the app.
 *
 * WHAT MAKES THIS SAFE IS NOT THIS FILE. Every action below is an RLS policy or
 * a security-definer function that re-checks the role in Postgres. The gate here
 * exists so an ordinary user sees a clear message instead of a broken table —
 * it is not the thing stopping them. The anon key is public, so anyone can issue
 * these same calls by hand and the database has to be the one saying no.
 */

import {
  currentUser, signInWithGoogle, signOut, captureRedirect, fetchUser, rpc, select,
} from '../../app/js/core/supabase.js';

import { mountListings } from './listings.js';
import { mountCashouts } from './cashouts.js';
import { mountPartners } from './partners.js';
import { mountMedia } from './media.js';
import { mountSettings } from './settings.js';

const $ = (sel) => document.querySelector(sel);

const VIEWS = {
  listings: mountListings,
  cashouts: mountCashouts,
  partners: mountPartners,
  media: mountMedia,
  settings: mountSettings,
};

/* ------------------------------------------------------------------ toast -- */

let toastTimer = null;

export function toast(message, bad = false) {
  const el = $('[data-toast]');
  el.textContent = message;
  el.classList.toggle('is-bad', bad);
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, bad ? 6000 : 3000);
}

/** Every admin action funnels through here so no failure is ever silent. */
export async function act(label, fn) {
  try {
    const out = await fn();
    toast(label);
    return out;
  } catch (err) {
    console.error(label, err);
    toast(`${label} failed — ${err.message ?? err}`, true);
    throw err;
  }
}

/* ------------------------------------------------------------------- gate -- */

async function isAdmin(userId) {
  const rows = await select('profiles', {
    select: 'role',
    filters: [`id=eq.${userId}`],
    limit: 1,
  });
  return rows?.[0]?.role === 'admin';
}

function showGate(message, canSignIn) {
  $('[data-gate]').hidden = false;
  $('[data-panel]').hidden = true;
  $('[data-gate-msg]').textContent = message;
  $('[data-signin]').hidden = !canSignIn;
}

/* --------------------------------------------------------------- routing -- */

let disposeView = null;

function go(name) {
  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.classList.toggle('is-on', b.dataset.tab === name);
  });

  disposeView?.();
  disposeView = null;

  const host = $('[data-view]');
  host.innerHTML = '';

  const mount = VIEWS[name];
  if (!mount) return;

  const result = mount(host);
  if (typeof result?.dispose === 'function') disposeView = result.dispose;

  location.hash = name;
}

/* ------------------------------------------------------------- overview -- */

const STAT_LABEL = {
  live: 'Live listings',
  pending: 'Awaiting review',
  expiring: 'Expiring in 48h',
  awaiting_purge: 'Videos to delete',
  open_cashouts: 'Open cashouts',
  sellers: 'Sellers',
  leads_7d: 'Leads (7d)',
  partners: 'Active partners',
};

export async function refreshOverview() {
  try {
    const stats = await rpc('admin_overview');
    const entries = Object.entries(STAT_LABEL)
      .filter(([k]) => stats?.[k] !== undefined);

    $('[data-stats]').innerHTML = entries.map(([key, label]) => `
      <div class="ad-stat${key === 'pending' && stats[key] > 0 ? ' is-warn' : ''}${
        key === 'open_cashouts' && stats[key] > 0 ? ' is-warn' : ''}">
        <span class="ad-stat-v">${stats[key]}</span>
        <span class="ad-stat-l">${label}</span>
      </div>`).join('');

    // The cashout tab carries a badge because money waiting on a human is the
    // one thing here that should nag.
    const badge = $('[data-badge-cashouts]');
    const open = Number(stats?.open_cashouts ?? 0);
    badge.hidden = open === 0;
    badge.textContent = String(open);
  } catch (err) {
    console.warn('overview failed:', err);
    $('[data-stats]').innerHTML =
      '<p class="ad-empty">Overview unavailable — the admin functions may not be deployed yet.</p>';
  }
}

/* ------------------------------------------------------------------ boot -- */

async function boot() {
  await captureRedirect();

  let user = currentUser();
  if (!user) {
    try { user = await fetchUser(); } catch { /* not signed in */ }
  }

  if (!user) {
    showGate('Sign in with the account that has the admin role.', true);
    return;
  }

  $('[data-who]').textContent = user.email ?? 'Signed in';
  $('[data-signout]').hidden = false;

  let ok = false;
  try {
    ok = await isAdmin(user.id);
  } catch (err) {
    showGate(`Could not read your profile — ${err.message}`, false);
    return;
  }

  if (!ok) {
    showGate(
      `${user.email ?? 'This account'} is not an admin. Ask for the role to be granted, `
      + 'then reload.',
      false,
    );
    return;
  }

  $('[data-gate]').hidden = true;
  $('[data-panel]').hidden = false;

  await refreshOverview();
  go(location.hash.replace('#', '') || 'listings');
}

document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { go(tab.dataset.tab); return; }

  if (e.target.closest('[data-signin]')) {
    signInWithGoogle(location.origin + location.pathname);
    return;
  }

  if (e.target.closest('[data-signout]')) {
    signOut().then(() => location.reload());
  }
});

window.addEventListener('hashchange', () => {
  const name = location.hash.replace('#', '');
  if (VIEWS[name]) go(name);
});

boot();
