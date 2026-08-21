/**
 * Services home — the daily-habit screen.
 *
 * One question, answered above the fold: is there something for me today, and
 * what do I get for it. Streak and coins sit at the top because they are the
 * reason to come back; the challenges are the hero because they are the reason
 * to stay.
 *
 * Nothing here is hardcoded any more. Challenges are rows in Supabase uploaded
 * by an admin, and every number shown — coins, streak, thresholds — comes from
 * the server in one call, so the screen can never disagree with what the
 * database will actually enforce.
 *
 * The screen renders IMMEDIATELY with whatever it knows and fills in as the two
 * requests land. A tools panel that shows a spinner before it shows a
 * calculator has failed at the thing it is for.
 */

import { h, on, esc, num } from '../../ui/dom.js';
import { summary, checkIn, openChallenges, countdown, secondsLeft } from '../data.js';
import { onAccountChange } from '../../core/auth.js';

const ICON = {
  flame: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c4 0 6-2.7 6-6 0-4-3-5-3-9 0 0-3 1.5-3 5 0-2-1-3-1-3s-5 3-5 7c0 3.3 2 6 6 6z"/></svg>`,
  coin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5v9M9.5 10h4a1.8 1.8 0 0 1 0 3.6h-3a1.8 1.8 0 0 0 0 3.6h4"/></svg>`,
  arrow: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
  calc: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/></svg>`,
  cap: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-5 9 5-9 5z"/><path d="M7 11v5c0 1.5 2.2 3 5 3s5-1.5 5-3v-5"/></svg>`,
  users: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  swap: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10h12l-3-3M17 14H5l3 3"/></svg>`,
  check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5 9.5 18 20 6.5"/></svg>`,
  poll: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 20V10M12 20V4M18 20v-7"/></svg>`,
  paper: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h4"/></svg>`,
};

/* A challenge card. Deliberately the same shell for both kinds — a poll and a
   quiz are different games, but they are the same PROMISE to the user: do this
   today, get coins. Only the verb and the reward line differ. */
function challengeCard(c, mine) {
  const poll = c.kind === 'poll';
  const left = secondsLeft(c.closes_at);
  const done = poll ? !!mine : !!mine?.submitted_at;

  const reward = poll
    ? `${num.format(c.coin_award)} coins if your pick wins`
    : `up to ${num.format(c.coin_award)} coins — you get your percentage`;

  let cta;
  if (done && poll) cta = 'See live results';
  else if (done) cta = 'See your result';
  else if (poll) cta = 'Cast your vote';
  else cta = 'Enter challenge code';

  return `
    <article class="ch k-${poll ? 'poll' : 'cbt'} ${done ? 'is-done' : ''}" data-challenge="${esc(c.id)}">
      <div class="ch-top">
        <span class="ch-ico">${poll ? ICON.poll : ICON.paper}</span>
        <span class="ch-meta">
          <span class="ch-name">${esc(c.title)}</span>
          <span class="ch-sub">${esc(c.subtitle ?? '')}</span>
        </span>
        ${done ? '<span class="ch-badge">Done</span>' : ''}
      </div>

      <div class="ch-facts">
        <span class="ch-reward">${esc(reward)}</span>
        <span class="ch-clock" data-clock="${esc(c.closes_at)}">${countdown(left)} left</span>
      </div>

      <button class="ch-cta" data-open="${esc(c.id)}" data-kind="${c.kind}">
        <span>${cta}</span>${ICON.arrow}
      </button>
    </article>
  `;
}

export function homeView({ router }) {
  const el = h(`
    <div class="sv">

      <!-- 1. TOOLS. First because they are the only thing here that works
              without an account, and the reason most people open this side. -->
      <section class="sv-card">
        <h3 class="sv-eyebrow">Campus tools</h3>
        <div class="sv-grid">
          <button class="tile tool-1" data-go="aggregate">
            <span class="tile-ico">${ICON.calc}</span>
            <span class="tile-name">Aggregate</span>
            <span class="tile-sub">Post-UTME</span>
          </button>
          <button class="tile tool-2" data-go="cgpa">
            <span class="tile-ico">${ICON.cap}</span>
            <span class="tile-name">CGPA</span>
            <span class="tile-sub">Average</span>
          </button>
        </div>
        <!-- Print Hub is built but not switched on yet; it is hidden rather
             than shown disabled, because a dead button is worse than no
             button. Restore by putting its tile back here. -->
      </section>

      <!-- 2. WALLET. Streak, coins, and the two things you can do with them. -->
      <section class="sv-card is-gold">
        <h3 class="sv-eyebrow is-gold">Wallet &amp; rewards</h3>

        <div class="sv-stats">
          <div class="stat-pill">
            <span class="stat-ico stat-ico-flame">${ICON.flame}</span>
            <span class="stat-val u-num" data-streak>—</span>
            <span class="stat-lbl">day streak</span>
          </div>
          <div class="stat-pill">
            <span class="stat-ico stat-ico-coin">${ICON.coin}</span>
            <span class="stat-val u-num" data-coins>—</span>
            <span class="stat-lbl">coins</span>
          </div>
        </div>

        <!-- Attendance. The streak is the gate on cashing out, so the way to
             extend it has to sit right beside the number it moves. -->
        <button class="checkin" data-checkin disabled>
          <span class="checkin-ico">${ICON.check}</span>
          <span class="checkin-text">
            <span class="checkin-name" data-checkin-name>Mark today</span>
            <span class="checkin-sub" data-checkin-sub>Loading…</span>
          </span>
        </button>

        <div class="sv-rows">
          <button class="row-link" data-go="refer">
            <span class="row-ico">${ICON.users}</span>
            <span class="row-meta">
              <span class="row-name">Refer a friend</span>
              <span class="row-sub">Invite a friend, get more coins</span>
            </span>
            ${ICON.arrow}
          </button>
          <button class="row-link" data-go="swap">
            <span class="row-ico">${ICON.swap}</span>
            <span class="row-meta">
              <span class="row-name">Swap coins</span>
              <span class="row-sub" data-swap-sub>Turn coins into cash</span>
            </span>
            ${ICON.arrow}
          </button>
        </div>
      </section>

      <!-- 3. TODAY. Filled from Supabase; nothing below is hardcoded. -->
      <section class="sv-card">
        <h3 class="sv-eyebrow">Today's challenges</h3>
        <div data-challenges>
          <p class="sv-hint">Loading today's challenges…</p>
        </div>
      </section>

      <button class="row-link is-quiet" data-go="guide">
        <span class="row-meta u-center">
          <span class="row-name is-quiet">How does this app work?</span>
        </span>
      </button>

    </div>
  `);

  const $ = (sel) => el.querySelector(sel);
  let alive = true;
  let state = null;

  /* ------------------------------------------------------------ wallet -- */

  function paintSummary(s) {
    state = s;
    $('[data-streak]').textContent = num.format(s.streak ?? 0);
    $('[data-coins]').textContent = num.format(s.coins ?? 0);

    const btn = $('[data-checkin]');
    const name = $('[data-checkin-name]');
    const sub = $('[data-checkin-sub]');

    if (!s.signedIn) {
      btn.disabled = false;
      btn.classList.remove('is-done');
      name.textContent = 'Sign in to start a streak';
      sub.textContent = 'Your streak is what unlocks cashing out';
    } else if (s.checkedInToday) {
      btn.disabled = true;
      btn.classList.add('is-done');
      name.textContent = 'Marked for today';
      sub.textContent = `Come back tomorrow to reach day ${(s.streak ?? 0) + 1}`;
    } else {
      btn.disabled = false;
      btn.classList.remove('is-done');
      name.textContent = 'Mark today';
      sub.textContent = s.streak
        ? `Keep your ${s.streak}-day streak alive`
        : 'Start your streak';
    }

    // Say the real requirement rather than a rounded slogan, and say which
    // half is missing — "1,000 coins" is useless to someone with 1,200 who
    // has not kept a streak.
    const swapSub = $('[data-swap-sub]');
    const minC = s.minCoins ?? 1000;
    const minS = s.minStreak ?? 7;

    if (!s.signedIn) {
      swapSub.textContent = `${num.format(minC)} coins and a ${minS}-day streak`;
    } else if (s.openRedemption) {
      swapSub.textContent = 'A swap is being processed';
    } else if (s.canSwap) {
      swapSub.textContent = 'You can swap now';
    } else if ((s.streak ?? 0) < minS) {
      swapSub.textContent = `${minS - (s.streak ?? 0)} more days of streak needed`;
    } else {
      swapSub.textContent = `${num.format(minC - (s.coins ?? 0))} more coins needed`;
    }
  }

  async function refresh() {
    const s = await summary();
    if (alive) paintSummary(s);
  }

  /* Re-read whenever the account changes, not just once on mount.
   *
   * This screen is built at boot and then stays alive behind a sliding panel
   * for the rest of the session, so signing in afterwards used to leave it
   * showing "Sign in to start a streak" to somebody who had just signed in.
   * It was not a stale cache — it was a screen that had simply never been told.
   *
   * `onAccountChange` fires immediately with the current state as well as on
   * every later change, so this doubles as the initial load. */
  const offAccount = onAccountChange(() => { refresh(); });

  /* -------------------------------------------------------- challenges -- */

  let challenges = [];

  async function loadChallenges() {
    const rows = await openChallenges();
    if (!alive) return;

    challenges = rows;
    const box = $('[data-challenges]');

    if (!rows.length) {
      box.innerHTML = `
        <p class="sv-hint">Nothing running right now. New polls and challenges
        are posted most days — check back tomorrow.</p>`;
      return;
    }

    /* Each card needs to know whether THIS user has already played, and that
       is one request per challenge. Fired together rather than in sequence:
       three sequential round trips on a 300 ms connection is a second of
       staring at placeholders. */
    const { myVote, myAttempt } = await import('../data.js');
    const mine = await Promise.all(
      rows.map((c) => (c.kind === 'poll' ? myVote(c.id) : myAttempt(c.id))),
    );
    if (!alive) return;

    box.innerHTML = rows.map((c, i) => challengeCard(c, mine[i])).join('');
  }

  loadChallenges();

  /* The countdowns tick together off one timer. A timer per card would be
     three timers doing the same arithmetic on a phone that has better uses
     for its wakeups. */
  const tick = setInterval(() => {
    if (!alive) return;
    for (const node of el.querySelectorAll('[data-clock]')) {
      const left = secondsLeft(node.dataset.clock);
      node.textContent = left > 0 ? `${countdown(left)} left` : 'closed';
      node.classList.toggle('is-urgent', left > 0 && left < 3600);
    }
  }, 1000);

  /* ------------------------------------------------------------ events -- */

  const offGo = on(el, 'click', '[data-go]', (_e, btn) => {
    if (btn.disabled) return;
    router.push(btn.dataset.go, { summary: state });
  });

  const offOpen = on(el, 'click', '[data-open]', (_e, btn) => {
    const c = challenges.find((x) => x.id === btn.dataset.open);
    if (!c) return;
    router.push(c.kind === 'poll' ? 'poll' : 'quiz', { challenge: c });
  });

  const offCheck = on(el, 'click', '[data-checkin]', async (_e, btn) => {
    if (!state?.signedIn) {
      document.querySelector('[data-tab="account"]')?.click();
      return;
    }

    btn.disabled = true;
    try {
      const r = await checkIn();
      // Repaint from what the SERVER says the streak now is, never from a
      // local increment — those two drift the moment anything goes wrong.
      paintSummary({ ...state, streak: r.current_days, coins: r.balance,
                     checkedInToday: true,
                     canSwap: r.current_days >= (state.minStreak ?? 7)
                              && r.balance >= (state.minCoins ?? 1000) });
      if (r.awarded > 0) flash(`+${r.awarded} coins`);
      if (navigator.vibrate) navigator.vibrate(12);
    } catch (err) {
      btn.disabled = false;
      flash(err.message || 'Could not mark today', true);
    }
  });

  /** A short confirmation that does not need dismissing. */
  function flash(text, bad = false) {
    const t = h(`<div class="sv-flash ${bad ? 'is-bad' : ''}">${esc(text)}</div>`);
    el.appendChild(t);
    requestAnimationFrame(() => t.classList.add('is-in'));
    setTimeout(() => { t.classList.remove('is-in'); setTimeout(() => t.remove(), 300); }, 2200);
  }

  return {
    el,
    dispose() {
      alive = false;
      clearInterval(tick);
      offAccount();
      offGo(); offOpen(); offCheck();
    },
  };
}
