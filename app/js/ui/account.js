/**
 * Account sheet — sign in, credit balance, and what you may do.
 *
 * Deliberately blunt about the selling rule. A student who cannot work out why
 * there is no sell button will assume the app is broken, so the sheet says
 * plainly which address can list and which cannot.
 */

import {
  onAccountChange, signInWithGoogle, leave, isStudent, creditBalance,
} from '../core/auth.js';
import { CONFIG } from '../core/config.js';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

const GOOGLE_MARK = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
  <path fill="#4285F4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7C21.7 18.9 23 15.9 23 12.3z"/>
  <path fill="#34A853" d="M12 24c3.1 0 5.7-1 7.6-2.8l-3.7-2.9c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.7H1.8v3C3.7 21.4 7.6 24 12 24z"/>
  <path fill="#FBBC05" d="M5.6 14.7a7.2 7.2 0 0 1 0-4.6v-3H1.8a12 12 0 0 0 0 10.6l3.8-3z"/>
  <path fill="#EA4335" d="M12 4.8c1.7 0 3.2.6 4.4 1.7l3.3-3.3C17.7 1.2 15.1 0 12 0 7.6 0 3.7 2.6 1.8 6.1l3.8 3C6.5 6.8 9 4.8 12 4.8z"/>
</svg>`;

function signedOut() {
  return `
    <div class="acct-hero">
      <h2 class="acct-title">Sign in</h2>
      <p class="acct-sub">Browse and search without an account. Sign in to save
         listings, message sellers and sell your own things.</p>
    </div>
    <button class="acct-google" data-signin>${GOOGLE_MARK}<span>Continue with Google</span></button>
    <p class="acct-note">
      Selling needs a <strong>${esc(CONFIG.campus.studentDomain)}</strong> address.
      Any Google account can browse and buy.
    </p>
  `;
}

function signedIn({ user, profile }) {
  const name = profile?.display_name ?? user.email;
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  const student = isStudent();

  return `
    <div class="acct-head">
      <span class="acct-avatar">${esc(initial)}</span>
      <div class="acct-who">
        <span class="acct-name">${esc(name)}</span>
        <span class="acct-mail">${esc(user.email)}</span>
      </div>
    </div>

    <div class="acct-credits">
      <span class="acct-credit-num u-num">${creditBalance()}</span>
      <span class="acct-credit-label">credits</span>
      <span class="acct-credit-hint">Resets daily. Spend on listing or bumping.</span>
    </div>

    <div class="acct-status ${student ? 'is-ok' : ''}">
      ${student
        ? 'Verified student — you can sell.'
        : `Browsing only. Selling needs a ${esc(CONFIG.campus.studentDomain)} address.`}
    </div>

    <button class="acct-out" data-signout>Sign out</button>
  `;
}

export function mountAccount(host) {
  const sheet = document.createElement('div');
  sheet.className = 'acct';
  sheet.hidden = true;
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-label', 'Account');
  host.appendChild(sheet);

  let state = { user: null };

  function render() {
    sheet.innerHTML = `
      <div class="acct-backdrop" data-close></div>
      <div class="acct-card">
        <button class="acct-x" data-close aria-label="Close">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
               stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>
        ${state.user ? signedIn(state) : signedOut()}
      </div>
    `;
  }

  function open() {
    render();
    sheet.hidden = false;
    requestAnimationFrame(() => sheet.classList.add('is-open'));
  }

  function close() {
    sheet.classList.remove('is-open');
    setTimeout(() => { sheet.hidden = true; }, 220);
  }

  sheet.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();
    if (e.target.closest('[data-signin]')) return signInWithGoogle();
    if (e.target.closest('[data-signout]')) { leave(); close(); }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !sheet.hidden) close();
  });

  onAccountChange((next) => {
    state = next;
    if (!sheet.hidden) render();
  });

  return { open, close };
}
