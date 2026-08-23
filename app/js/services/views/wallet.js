/**
 * Swap coins, and refer a friend.
 *
 * Two screens about the same thing — how coins become worth something — kept in
 * one file because they share the wallet's vocabulary and its honesty rules.
 *
 * ON SAYING NO CLEARLY.
 *
 * A locked cash-out is the most frustrating screen in any rewards product, and
 * the usual mistake is to hide the reason. So when a swap is refused this
 * screen says exactly which of the two gates is closed and how far off it is —
 * "3 more days of streak", not "not eligible". The thresholds shown are the
 * ones the server returned, so the screen cannot promise something the database
 * will then refuse.
 *
 * The gates themselves live in `request_redemption()`, re-checked inside the
 * transaction that debits. Everything here is presentation.
 */

import { h, on, esc, num } from '../../ui/dom.js';
import { summary, requestSwap, myRedemptions, referralStatus } from '../data.js';

const ARROW = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;

const STATUS_COPY = {
  requested: 'Being reviewed',
  approved: 'Approved — sending',
  paid: 'Paid',
  rejected: 'Declined',
};

/* ---------------------------------------------------------------- swap -- */

export function swapView({ router }) {
  const el = h(`
    <div class="sv">
      <section class="sv-card is-gold">
        <h3 class="sv-eyebrow is-gold">Swap coins for cash</h3>
        <div class="swap-head">
          <span class="swap-bal u-num" data-bal>—</span>
          <span class="swap-bal-lbl">coins in your wallet</span>
          <span class="swap-worth" data-worth></span>
        </div>
        <div data-gates></div>
      </section>

      <section class="sv-card" data-form hidden>
        <h3 class="sv-eyebrow">How much</h3>
        <input class="qz-code" data-coins type="number" inputmode="numeric" placeholder="1000">
        <label class="qz-code-label" for="swap-dest">Where should it go?</label>
        <input class="qz-code" id="swap-dest" data-dest type="text"
               placeholder="Phone number or bank account" maxlength="64">
        <p class="qz-err" data-err></p>
        <button class="ch-cta" data-submit><span>Request swap</span>${ARROW}</button>
        <p class="qz-explain">
          Swaps are checked by hand before they are sent, so this is not instant.
          Your coins leave your wallet as soon as you request, and come back if
          the request is declined.
        </p>
      </section>

      <section class="sv-card" data-history hidden>
        <h3 class="sv-eyebrow">Your swaps</h3>
        <div data-list></div>
      </section>
    </div>
  `);

  const $ = (s) => el.querySelector(s);
  let alive = true;
  let state = null;

  function paint(s) {
    state = s;
    const minC = s.minCoins ?? 1000;
    const minS = s.minStreak ?? 7;
    const rate = s.nairaPer1000 ?? 0;

    $('[data-bal]').textContent = num.format(s.coins ?? 0);
    $('[data-worth]').textContent = rate
      ? `about ₦${num.format(Math.floor((s.coins ?? 0) * rate / 1000))} at today's rate`
      : '';

    const gates = $('[data-gates]');

    if (!s.signedIn) {
      gates.innerHTML = `<p class="swap-gate">Sign in to build a streak and start earning.</p>`;
      return;
    }

    if (s.openRedemption) {
      gates.innerHTML = `<p class="swap-gate is-wait">
        You already have a swap being processed. You can request another once
        it is settled.</p>`;
      return;
    }

    /* Both gates, always shown, each ticked or not. Showing only the failing
       one makes the second refusal feel like a moved goalpost. */
    const streakOk = (s.streak ?? 0) >= minS;
    const coinsOk = (s.coins ?? 0) >= minC;

    gates.innerHTML = `
      <ul class="swap-gates">
        <li class="${streakOk ? 'is-ok' : ''}">
          <span class="swap-tick">${streakOk ? '✓' : '○'}</span>
          <span>${minS}-day streak
            <em>${streakOk ? 'done' : `${minS - (s.streak ?? 0)} more day${minS - (s.streak ?? 0) === 1 ? '' : 's'}`}</em>
          </span>
        </li>
        <li class="${coinsOk ? 'is-ok' : ''}">
          <span class="swap-tick">${coinsOk ? '✓' : '○'}</span>
          <span>${num.format(minC)} coins
            <em>${coinsOk ? 'done' : `${num.format(minC - (s.coins ?? 0))} to go`}</em>
          </span>
        </li>
      </ul>
      ${streakOk && coinsOk ? '' : `<p class="swap-gate">
        Keep checking in daily and taking the challenges — both move at once.</p>`}
    `;

    $('[data-form]').hidden = !(streakOk && coinsOk);
    if (streakOk && coinsOk) $('[data-coins]').value = String(minC);
  }

  async function load() {
    const s = await summary();
    if (!alive) return;
    paint(s);

    const rows = await myRedemptions();
    if (!alive || !rows.length) return;

    $('[data-history]').hidden = false;
    $('[data-list]').innerHTML = rows.map((r) => `
      <div class="swap-row">
        <span class="swap-row-main">
          <span class="u-num">${num.format(r.coins)}</span> coins
          → ₦<span class="u-num">${num.format(r.naira_value)}</span>
        </span>
        <span class="swap-row-status is-${esc(r.status)}">
          ${esc(STATUS_COPY[r.status] ?? r.status)}
        </span>
      </div>
    `).join('');
  }

  load();

  const off = on(el, 'click', '[data-submit]', async (_e, btn) => {
    const coins = Number($('[data-coins]').value);
    const dest = $('[data-dest]').value.trim();
    const err = $('[data-err]');

    if (!Number.isFinite(coins) || coins <= 0) {
      err.textContent = 'How many coins?'; return;
    }
    if (dest.length < 6) {
      err.textContent = 'Where should we send it?'; return;
    }

    btn.disabled = true;
    err.textContent = '';
    try {
      const r = await requestSwap(coins, dest);
      if (!alive) return;
      el.innerHTML = `
        <section class="sv-card">
          <div class="qz-badge is-success">✓</div>
          <p class="qz-band">Swap requested</p>
          <p class="qz-explain">
            ${num.format(r.coins)} coins are on their way to ₦${num.format(r.naira)}.
            We check every swap by hand before sending, so give it a day.
          </p>
          <button class="qz-nav" data-home>Back to tools</button>
        </section>`;
      el.querySelector('[data-home]').addEventListener('click', () => router.back());
    } catch (e) {
      btn.disabled = false;
      err.textContent = e.message || 'Could not request that swap.';
    }
  });

  return { el, dispose() { alive = false; off(); } };
}

/* --------------------------------------------------------------- refer -- */

/**
 * Refer a friend.
 *
 * The screen exists to make ONE rule impossible to miss: nobody is paid until
 * the friend has actually turned up for `minStreak` separate days.
 *
 * That rule is the owner's, and their reasoning was the right one — *"we need
 * active users not dormant emails."* Paying on signup puts a bounty on creating
 * accounts, and since coins convert to cash, the cheapest way to collect that
 * bounty is to create the accounts yourself. Attaching the reward to repeat
 * visits on separate days makes the fraud cost more than the payout.
 *
 * So the screen shows two numbers, not one: how many people you invited, and
 * how many actually stuck. A referrer who sees "4 invited, 1 active" learns the
 * rule from the interface instead of from a support conversation about why
 * their coins never arrived.
 */
export function referView() {
  const el = h(`
    <div class="sv">
      <section class="sv-card is-gold">
        <h3 class="sv-eyebrow is-gold">Refer a friend</h3>
        <div data-body>
          <p class="sv-hint">Loading your code…</p>
        </div>
      </section>

      <section class="sv-card">
        <h3 class="sv-eyebrow">How it pays</h3>
        <ul class="guide-list" data-rules></ul>
        <p class="qz-explain" data-why></p>
      </section>
    </div>
  `);

  const $ = (s) => el.querySelector(s);
  let alive = true;
  let link = '';

  (async () => {
    const st = await referralStatus();
    if (!alive) return;

    const need = st.minStreak ?? 3;
    const mine = st.award ?? 0;
    const theirs = st.friendAward ?? 0;

    $('[data-rules]').innerHTML = [
      'Your friend installs the app and signs in with your code.',
      `They check in on ${need} separate days — that is what proves they are real.`,
      `You get ${num.format(mine)} coins. They get ${num.format(theirs)}.`,
      'Once per friend, and it counts towards swapping for cash.',
    ].map((t) => `<li>${esc(t)}</li>`).join('');

    $('[data-why]').textContent =
      `The ${need}-day wait is deliberate. Coins are worth real money, so paying `
      + 'the moment an account is created would just pay people to create '
      + 'accounts. Nobody is paid until your friend is genuinely using the app.';

    if (!st.signedIn || !st.code) {
      $('[data-body]').innerHTML =
        '<p class="swap-gate">Sign in to get your invite code.</p>';
      return;
    }

    link = `${location.origin}${location.pathname}?ref=${st.code}`;

    $('[data-body]').innerHTML = `
      <div class="ref-code">
        <span class="ref-code-lbl">Your invite code</span>
        <span class="ref-code-val u-num">${esc(st.code)}</span>
      </div>

      <!-- Invited versus active, side by side. The gap between them IS the
           rule, and showing only the first number would be a small lie. -->
      <div class="ref-stats">
        <div class="ref-stat">
          <span class="ref-stat-v u-num">${num.format(st.invited ?? 0)}</span>
          <span class="ref-stat-l">invited</span>
        </div>
        <div class="ref-stat is-good">
          <span class="ref-stat-v u-num">${num.format(st.qualified ?? 0)}</span>
          <span class="ref-stat-l">stuck around</span>
        </div>
      </div>

      ${(st.invited ?? 0) > (st.qualified ?? 0) ? `
        <p class="swap-gate">
          ${num.format((st.invited ?? 0) - (st.qualified ?? 0))} of your friends
          have not reached ${need} days yet. Nudge them.
        </p>` : ''}

      <!-- Own classes, not borrowed ones. These were .ch-cta and .qz-nav,
           which are a challenge-card CTA and a quiz FOOTER button. .qz-nav
           carries flex:1, which inside this column-flex card means flex-basis
           0 on the VERTICAL axis, so the button collapsed and sat on top of
           the one above it. -->
      <div class="ref-actions">
        <button class="ref-share" data-share><span>Share your link</span>${ARROW}</button>
        <button class="ref-copy" data-copy>Copy link</button>
      </div>
      <p class="ref-msg" data-msg></p>
    `;
  })();

  const say = (t) => { const m = $('[data-msg]'); if (m) m.textContent = t; };

  const offShare = on(el, 'click', '[data-share]', async () => {
    const text = 'Buy and sell anything on campus — and get paid for daily challenges.';
    if (navigator.share) {
      try { await navigator.share({ title: 'FindOffCampus', text, url: link }); } catch { /* dismissed */ }
    } else {
      await navigator.clipboard?.writeText(link).catch(() => {});
      say('Link copied.');
    }
  });

  const offCopy = on(el, 'click', '[data-copy]', async () => {
    await navigator.clipboard?.writeText(link).catch(() => {});
    say('Link copied.');
  });

  return { el, dispose() { alive = false; offShare(); offCopy(); } };
}
