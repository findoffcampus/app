/**
 * Ask for something — the compose sheet behind a request card.
 *
 * One line, a budget, an optional category. Deliberately the same shape as the
 * studio's describe step, because it is the same skill: say it in one sentence
 * and move on. Nothing here should take longer than the thought did.
 */

import { postRequest } from './requests.js';
import { currentUser } from '../core/supabase.js';

const MAX = 140;

const CATEGORIES = [
  [null, 'Anything'],
  ['electronics', 'Electronics'],
  ['appliances', 'Appliances'],
  ['furniture', 'Furniture'],
  ['books', 'Books'],
  ['fashion', 'Fashion'],
  ['housing', 'Housing'],
];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

export function mountAsk(host, { onPosted, onNeedSignIn } = {}) {
  const el = document.createElement('div');
  el.className = 'ask';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Post a request');
  host.appendChild(el);

  let category = null;
  let busy = false;

  function render() {
    el.innerHTML = `
      <div class="ask-backdrop" data-close></div>
      <div class="ask-card">
        <button class="ask-x" data-close aria-label="Close">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
               stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>

        <h2 class="ask-title">What are you looking for?</h2>
        <p class="ask-sub">Sellers see this in the feed. It disappears after 48 hours.</p>

        <input class="ask-input" data-text maxlength="${MAX}" autocomplete="off"
               enterkeyhint="send"
               placeholder="Fridge for a self-con, working, under 40k">
        <span class="ask-count"><span data-count>0</span>/${MAX}</span>

        <label class="ask-field">
          <span class="ask-label">Budget (optional)</span>
          <input class="ask-input" data-budget type="number" inputmode="numeric" min="0"
                 placeholder="40000" autocomplete="off">
        </label>

        <div class="ask-field">
          <span class="ask-label">Category</span>
          <div class="ask-chips">
            ${CATEGORIES.map(([id, label]) => `
              <button class="ask-chip ${id === category ? 'is-on' : ''}"
                      data-cat="${id ?? ''}">${esc(label)}</button>
            `).join('')}
          </div>
        </div>

        <button class="ask-go" data-post>Post request</button>
        <p class="ask-error" data-err hidden></p>
      </div>
    `;
  }

  function open() {
    if (!currentUser()) { onNeedSignIn?.(); return; }
    category = null;
    render();
    el.hidden = false;
    requestAnimationFrame(() => {
      el.classList.add('is-open');
      el.querySelector('[data-text]')?.focus();
    });
  }

  function close() {
    el.classList.remove('is-open');
    setTimeout(() => { el.hidden = true; el.innerHTML = ''; }, 220);
  }

  async function submit() {
    if (busy) return;

    const err = el.querySelector('[data-err]');
    const text = el.querySelector('[data-text]')?.value ?? '';
    const budget = el.querySelector('[data-budget]')?.value ?? '';
    const go = el.querySelector('[data-post]');

    const show = (m) => { err.textContent = m; err.hidden = false; };

    if (text.trim().length < 4) return show('Say what you are looking for.');

    busy = true;
    go.disabled = true;
    go.textContent = 'Posting…';
    err.hidden = true;

    try {
      const row = await postRequest({ text, category, budgetMax: budget || null });
      close();
      onPosted?.(row);
    } catch (e) {
      show(e.message || 'Could not post that.');
      go.disabled = false;
      go.textContent = 'Post request';
    } finally {
      busy = false;
    }
  }

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();
    if (e.target.closest('[data-post]')) return submit();

    const cat = e.target.closest('[data-cat]');
    if (cat) {
      category = cat.dataset.cat || null;
      el.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('is-on', b === cat));
    }
  });

  el.addEventListener('input', (e) => {
    if (e.target.dataset?.text !== undefined) {
      const c = el.querySelector('[data-count]');
      if (c) c.textContent = String(e.target.value.length);
    }
  });

  // One line means one line, same as the studio.
  el.addEventListener('keydown', (e) => {
    if (e.target.dataset?.text !== undefined && e.key === 'Enter') {
      e.preventDefault();
      submit();
    }
    if (e.key === 'Escape' && !el.hidden) close();
  });

  return { open, close };
}
