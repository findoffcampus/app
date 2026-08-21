/**
 * "What students want" — the demand board.
 *
 * Reached from the Sell tab, because the only person who can answer a request
 * is a seller and that is where sellers are. It opens on the way INTO the
 * studio, so the last thing someone sees before deciding what to film is what
 * the campus is currently asking for.
 *
 * READ-ONLY, on purpose. There is no reply, no "I have this", no thread. A
 * seller answers a request by listing the thing. Anything else is a messaging
 * product with moderation costs and no revenue attached.
 *
 * TWO LEVELS, AND THE TOP ONE IS THE POINT.
 *
 * The board leads with aggregated demand — "mattress · 40 students looking" —
 * rather than a reverse-chronological wall. At two hundred open requests a raw
 * list is unreadable, and even at twenty it buries the signal: a seller does
 * not want to read forty ways of saying "mattress", they want to know that
 * mattresses are what the campus is short of. Tapping a term opens the
 * individual requests behind it, each timestamped, for anyone who wants the
 * detail — a budget, a size, a hall.
 */

import { loadRequests, demand, ago, budgetLabel } from './requests.js';

const CATEGORY_LABEL = {
  electronics: 'Electronics',
  appliances: 'Appliances',
  furniture: 'Furniture',
  books: 'Books',
  fashion: 'Fashion',
  housing: 'Housing',
  roommate: 'Roommates',
  other: 'Other',
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/** One line of the demand list. */
function termRowHTML(row) {
  const budget = row.budget ? budgetLabel(row.budget) : '';

  return `
    <button class="bd-row" data-term="${esc(row.term)}">
      <span class="bd-term">${esc(row.term)}</span>
      <span class="bd-count">${row.count} looking</span>
      ${budget ? `<span class="bd-budget">${esc(budget)}</span>` : ''}
      <svg class="bd-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="m9 5 7 7-7 7"/>
      </svg>
    </button>
  `;
}

/** One individual request, timestamped. */
function requestRowHTML(r) {
  const cat = CATEGORY_LABEL[r.category] ?? '';
  const budget = budgetLabel(r.budget_max);

  return `
    <li class="bd-req">
      <p class="bd-req-text">${esc(r.text)}</p>
      <span class="bd-req-meta">
        <span class="bd-req-when">${esc(ago(r.created_at))}</span>
        ${cat ? `<span class="bd-req-cat">${esc(cat)}</span>` : ''}
        ${budget ? `<span class="bd-req-budget">${esc(budget)}</span>` : ''}
      </span>
    </li>
  `;
}

export function mountBoard(host) {
  const el = document.createElement('div');
  el.className = 'bd';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'What students want');
  host.appendChild(el);

  let all = [];
  let rows = [];
  let openTerm = null;

  function close() {
    el.hidden = true;
    el.classList.remove('is-open');
    openTerm = null;
  }

  function renderEmpty(message) {
    el.querySelector('.bd-body').innerHTML = `<p class="bd-empty">${esc(message)}</p>`;
  }

  function renderList() {
    const body = el.querySelector('.bd-body');

    if (!all.length) {
      renderEmpty('Nobody has asked for anything in the last 48 hours. '
        + 'List what you have and you will be first.');
      return;
    }

    /* Terms only start being useful once more than one person has said them.
       When the board is too thin for that — a new campus, a quiet week — fall
       back to showing the requests themselves rather than an empty screen that
       makes a working feature look broken. */
    if (!rows.length) {
      body.innerHTML = `
        <p class="bd-lede">${all.length} student${all.length === 1 ? '' : 's'} asked for
          something in the last 48 hours.</p>
        <ul class="bd-reqs">${all.map(requestRowHTML).join('')}</ul>
      `;
      return;
    }

    body.innerHTML = `
      <p class="bd-lede">What the campus is short of right now.
        Every request expires after 48 hours, so this is live demand.</p>
      <div class="bd-rows">${rows.map(termRowHTML).join('')}</div>
      <p class="bd-foot">${all.length} open request${all.length === 1 ? '' : 's'} in total.</p>
    `;
  }

  function renderTerm(term) {
    const row = rows.find((r) => r.term === term);
    if (!row) return;

    openTerm = term;
    el.querySelector('.bd-body').innerHTML = `
      <button class="bd-back" data-back>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="m15 5-7 7 7 7"/>
        </svg>
        All demand
      </button>
      <h3 class="bd-term-title">${esc(row.term)}</h3>
      <p class="bd-lede">${row.count} student${row.count === 1 ? '' : 's'} asked for this.</p>
      <ul class="bd-reqs">${row.requests.map(requestRowHTML).join('')}</ul>
    `;
  }

  el.innerHTML = `
    <div class="bd-scrim" data-close></div>
    <section class="bd-sheet">
      <header class="bd-head">
        <h2 class="bd-title">What students want</h2>
        <button class="bd-close" data-close aria-label="Close">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
               stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12"/>
          </svg>
        </button>
      </header>
      <div class="bd-body"><p class="bd-empty">Loading…</p></div>
    </section>
  `;

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();
    if (e.target.closest('[data-back]')) { renderList(); openTerm = null; return; }

    const row = e.target.closest('[data-term]');
    if (row) renderTerm(row.dataset.term);
  });

  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || el.hidden) return;
    if (openTerm) { renderList(); openTerm = null; } else close();
  });

  return {
    async open() {
      el.hidden = false;
      // Next frame, so the transition has a start state to animate from.
      requestAnimationFrame(() => el.classList.add('is-open'));

      /* Always refetch. The board's entire claim is that it shows live demand,
         and a cached list from twenty minutes ago quietly breaks that. It is
         one small request against a table capped at users × categories. */
      all = await loadRequests();
      rows = demand(all);
      renderList();
    },
    close,
    destroy() { el.remove(); },
  };
}
