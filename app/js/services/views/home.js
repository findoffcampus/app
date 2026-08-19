/**
 * Services home — the daily-habit screen.
 *
 * This is the first thing a returning user sees on the services side, and its
 * whole job is to answer one question: is there something for me today, and
 * what do I get for it. Today's challenge is the hero; streak and coins sit
 * above it because they are the reason to come back, not decoration.
 *
 * Data is placeholder until the Supabase tables land — every value below is
 * labelled in the UI as such rather than presented as real.
 */

import { h, on, num } from '../../ui/dom.js';

const ICON = {
  flame: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c4 0 6-2.7 6-6 0-4-3-5-3-9 0 0-3 1.5-3 5 0-2-1-3-1-3s-5 3-5 7c0 3.3 2 6 6 6z"/></svg>`,
  coin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v9M9.5 10h4a1.8 1.8 0 0 1 0 3.6h-3a1.8 1.8 0 0 0 0 3.6h4"/></svg>`,
  arrow: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
  calc: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/></svg>`,
  cap: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-5 9 5-9 5z"/><path d="M7 11v5c0 1.5 2.2 3 5 3s5-1.5 5-3v-5"/></svg>`,
  trophy: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
    stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/><path d="M12 14v3M9 20h6"/></svg>`,
};

export function homeView({ router, state = {} }) {
  const streak = state.streak ?? 0;
  const coins = state.coins ?? 0;
  const today = state.today ?? { day: null, subject: null, questions: null, minutes: null };
  const done = state.completedToday ?? false;

  const el = h(`
    <div class="sv">

      <div class="sv-stats">
        <div class="stat-pill">
          <span class="stat-ico stat-ico-flame">${ICON.flame}</span>
          <span class="stat-val u-num">${streak}</span>
          <span class="stat-lbl">day streak</span>
        </div>
        <div class="stat-pill">
          <span class="stat-ico stat-ico-coin">${ICON.coin}</span>
          <span class="stat-val u-num">${num.format(coins)}</span>
          <span class="stat-lbl">coins</span>
        </div>
      </div>

      <section class="sv-section">
        <h3 class="sv-eyebrow">Today's challenge</h3>

        <div class="challenge ${done ? 'is-done' : ''}">
          <div class="challenge-top">
            <div>
              <p class="challenge-day">${today.day ? `Day ${today.day}` : 'No challenge loaded'}</p>
              <p class="challenge-sub">${
                today.subject
                  ? `${today.subject} · ${today.questions} questions · ${today.minutes} min`
                  : 'Connect the question bank to load today’s quiz'
              }</p>
            </div>
            ${done ? '<span class="challenge-badge">Done</span>' : ''}
          </div>

          <button class="challenge-cta" data-go="challenge" ${today.day ? '' : 'disabled'}>
            <span>${done ? 'See your result' : "Enter today's code"}</span>
            ${ICON.arrow}
          </button>
        </div>
      </section>

      <section class="sv-section">
        <h3 class="sv-eyebrow">Free tools</h3>
        <div class="sv-grid">
          <button class="tile" data-go="aggregate">
            <span class="tile-ico">${ICON.calc}</span>
            <span class="tile-name">Aggregate</span>
            <span class="tile-sub">Post-UTME score</span>
          </button>
          <button class="tile" data-go="cgpa">
            <span class="tile-ico">${ICON.cap}</span>
            <span class="tile-name">CGPA</span>
            <span class="tile-sub">Grade average</span>
          </button>
        </div>
      </section>

      <section class="sv-section">
        <button class="row-link" data-go="leaderboard">
          <span class="row-ico">${ICON.trophy}</span>
          <span class="row-meta">
            <span class="row-name">Leaderboard</span>
            <span class="row-sub">See where you rank</span>
          </span>
          ${ICON.arrow}
        </button>
      </section>

      <p class="sv-foot">Free to use. No account needed for the tools.</p>
    </div>
  `);

  const off = on(el, 'click', '[data-go]', (_e, btn) => {
    if (btn.disabled) return;
    router.push(btn.dataset.go);
  });

  return { el, dispose: off };
}
