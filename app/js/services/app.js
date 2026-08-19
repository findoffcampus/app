/**
 * The services app.
 *
 * A second application, not a panel of widgets. It owns its own header, its own
 * navigation stack, and its own views, and it is mounted inside whatever
 * container the shell gives it — a sliding panel on a phone, a docked pane on
 * desktop. Nothing here knows or cares which.
 */

import { createRouter } from './router.js';
import { homeView } from './views/home.js';
import { aggregateView, cgpaView, placeholderView } from './views/calculators.js';

const TITLES = {
  home: 'Student tools',
  aggregate: 'Aggregate calculator',
  cgpa: 'CGPA calculator',
  challenge: 'Daily challenge',
  leaderboard: 'Leaderboard',
};

export function mountServicesApp(container, { onRequestClose } = {}) {
  container.innerHTML = `
    <header class="sv-head">
      <button class="sv-back" data-back aria-label="Back" hidden>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
             stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="m15 6-6 6 6 6"/>
        </svg>
      </button>

      <div class="sv-titles">
        <h2 class="sv-title" data-title>Student tools</h2>
        <p class="sv-sub" data-sub>Free for aspirants and freshers</p>
      </div>

      <button class="sv-close" data-close aria-label="Close">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
             stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
          <path d="M18 6 6 18M6 6l12 12"/>
        </svg>
      </button>
    </header>

    <div class="sv-body u-scroll" data-mount></div>
  `;

  const mount = container.querySelector('[data-mount]');
  const backBtn = container.querySelector('[data-back]');
  const titleEl = container.querySelector('[data-title]');
  const subEl = container.querySelector('[data-sub]');

  // Placeholder until the Supabase tables and question bank exist. Shown as
  // "not loaded" rather than dressed up with invented numbers.
  const state = {
    streak: 0,
    coins: 0,
    completedToday: false,
    today: { day: null, subject: null, questions: null, minutes: null },
  };

  const views = {
    home: (ctx) => homeView({ ...ctx, state }),
    aggregate: aggregateView,
    cgpa: cgpaView,

    challenge: () => placeholderView({
      title: 'Daily challenge',
      body: 'Enter the code for the day to start. The quiz engine is built — this screen '
          + 'wires up once the question bank and daily codes are in Supabase.',
    }),

    leaderboard: () => placeholderView({
      title: 'Leaderboard',
      body: 'Rankings appear here once quiz results are being recorded.',
    }),
  };

  const router = createRouter({ mount, views });

  // Header reflects where you are in the stack.
  const originalGo = router.go;
  const originalPush = router.push;
  const originalBack = router.back;

  function syncHeader() {
    const name = router.current;
    titleEl.textContent = TITLES[name] ?? 'Student tools';
    subEl.hidden = name !== 'home';
    backBtn.hidden = !router.canGoBack;
  }

  router.go = (...a) => { originalGo(...a); syncHeader(); };
  router.push = (...a) => { originalPush(...a); syncHeader(); };
  router.back = (...a) => { const r = originalBack(...a); syncHeader(); return r; };

  container.addEventListener('click', (e) => {
    if (e.target.closest('[data-back]')) router.back();
    if (e.target.closest('[data-close]')) onRequestClose?.();
  });

  router.go('home');

  return {
    router,
    /** Escape should step back through the stack before closing the panel. */
    handleEscape() {
      return router.back();
    },
  };
}
