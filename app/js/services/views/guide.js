/**
 * How this app works.
 *
 * Not a FAQ and not terms of service. A new user arrives at a screen with two
 * currencies, a streak, a feed of videos and a quiz, and the honest question is
 * "what IS this". This answers that in the order someone actually needs it:
 * what the app is for, then how to buy, then how to sell, then how the money
 * works — and it is explicit about the parts people are right to be suspicious
 * of, because a rewards app that is vague about payouts reads as a scam.
 *
 * Written as plain sentences rather than marketing. Every number is described
 * in terms of what the server enforces, so this page cannot promise something
 * the database refuses.
 */

import { h, on, esc, num } from '../../ui/dom.js';
import { summary } from '../data.js';
import { appLink } from '../../data/links.js';

const SECTIONS = [
  {
    key: 'what',
    title: 'What FindOffCampus is',
    lead: 'A marketplace for students, on your campus.',
    body: [
      'Everything students buy and sell from each other lives here — mattresses, '
      + 'textbooks, laptops, fridges, haircuts, a room for the year. Housing is one '
      + 'category, not the whole app.',
      'Every listing is a short video of the actual item, filmed by the person '
      + 'selling it. No stock photos, because you cannot fake a video of the thing '
      + 'sitting in their room.',
      'Only people with a student email can sell. Anyone can buy.',
    ],
  },
  {
    key: 'buy',
    title: 'Finding something',
    lead: 'The app is built to get you out of it quickly.',
    body: [
      'Scroll the feed, or search. The whole catalogue is on your phone, so search '
      + 'is instant and works even when your connection is bad.',
      'Drag the gold dot onto any card to play its video without opening anything. '
      + 'Tap a card to see the full details and message the seller.',
      'Cannot find it? Post a request. Sellers see what students are asking for '
      + 'when they go to list something, so requests turn into listings.',
    ],
  },
  {
    key: 'sell',
    title: 'Selling something',
    lead: 'Film it, describe it in one line, publish.',
    body: [
      'Record a short clip, pick the frame buyers see first, and write one line '
      + 'about the item. The app turns that line into a proper spec table for you, '
      + 'and you can correct it before it goes live.',
      'Bigger cards in the feed cost more credits than small ones, because feed '
      + 'space is the scarce thing. Every seller gets free credits daily.',
      'New listings are always shown to people regardless of how popular you are. '
      + 'A small seller is never buried.',
    ],
  },
  {
    key: 'coins',
    title: 'Coins, and how they become money',
    lead: 'Coins are earned. Credits are bought. They are not the same thing.',
    body: [
      'COINS are earned: mark your attendance each day, take the daily challenge, '
      + 'back the winner in a campus poll, invite a friend. Coins can be swapped '
      + 'for cash.',
      'CREDITS are bought with money and spent on listing and promoting your own '
      + 'items. Credits cannot be turned back into cash, and coins cannot be spent '
      + 'on listings. Keeping them apart is what stops someone farming quizzes into '
      + 'free advertising.',
      'To swap coins for cash you need both a streak and a balance — the exact '
      + 'numbers are shown on the swap screen and are checked again by our servers '
      + 'when you request. Swaps are reviewed by a person before they are sent, so '
      + 'they are not instant.',
    ],
  },
  {
    key: 'challenges',
    title: 'Challenges and polls',
    lead: 'Two ways to earn, and they pay differently.',
    body: [
      'The GST challenge is a timed quiz. You are paid the percentage you score — '
      + 'get half the paper right and you get half the coins. One attempt per '
      + 'challenge, and you need the code of the day to start.',
      'Campus polls are live votes on things happening around campus. You get one '
      + 'vote and it cannot be changed. You only earn coins if the option you '
      + 'backed wins, so it is a prediction, not a survey.',
      'Every quiz is marked on our servers, never on your phone. Your score is not '
      + 'something the app can be tricked into inflating.',
    ],
  },
  {
    key: 'trust',
    title: 'Safety and fairness',
    lead: 'The parts you should check before trusting us.',
    body: [
      'Meet in public places on campus and check the item before you pay. We do not '
      + 'hold your money for a purchase — you deal with the seller directly.',
      'A verified seal means we have confirmed a student email. It is not a promise '
      + 'about the item.',
      'Your coin balance and every movement in it is recorded permanently. If a '
      + 'balance ever looks wrong, that record is what we check against.',
      'Views on a listing are counted by our servers, so the number is the same for '
      + 'everyone looking at it.',
    ],
  },
];

export function guideView() {
  const el = h(`
    <div class="sv">
      <section class="sv-card">
        <h3 class="guide-h">How FindOffCampus works</h3>
        <p class="guide-lead">
          Two apps in one. A marketplace where students buy and sell from each
          other, and a set of free tools that pay you for showing up.
        </p>
        <div class="guide-nums" data-nums></div>
      </section>

      ${SECTIONS.map((s, i) => `
        <section class="sv-card guide-sec ${i === 0 ? 'is-open' : ''}" data-sec="${s.key}">
          <button class="guide-btn" data-toggle="${s.key}">
            <span class="guide-btn-text">
              <span class="guide-title">${esc(s.title)}</span>
              <span class="guide-sub">${esc(s.lead)}</span>
            </span>
            <span class="guide-chev">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                   stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>
            </span>
          </button>
          <div class="guide-body">
            ${s.body.map((p) => `<p>${esc(p)}</p>`).join('')}
          </div>
</section>
      `).join('')}

      <!-- START NEW VIDEO CTA -->
      <section class="sv-card" style="margin-top: var(--s-5); display: flex; flex-direction: column; align-items: center; gap: var(--s-3); text-align: center; padding: var(--s-5); background: var(--c-raised); border: var(--border-hairline); border-radius: var(--r-xl);">
        <div>
          <h4 style="font-size: var(--t-callout); font-weight: var(--fw-bold); color: var(--c-text); margin-bottom: 4px;">Still not sure?</h4>
          <p style="font-size: var(--t-footnote); color: var(--c-text-muted); line-height: 1.4;">Watch a quick video breakdown of how everything works.</p>
        </div>
        <!-- URL and label come from the app_links table, so a new walkthrough
             is a row edit in the dashboard rather than a deploy. Hidden until
             it resolves: a Watch button that goes nowhere is worse than no
             button at all. -->
        <a data-guide-video target="_blank" rel="noopener noreferrer" style="display: none; align-items: center; gap: var(--s-2); height: var(--tap-min, 44px); padding: 0 var(--s-5); border-radius: var(--r-pill); background: var(--c-gold); color: var(--c-text-on-gold); font-size: var(--t-footnote); font-weight: var(--fw-bold); text-decoration: none; transition: opacity 0.2s;">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M21.8 8.001c.2 1.172.2 3.843.2 3.999s0 2.827-.2 3.999a2.91 2.91 0 0 1-2.046 2.072C17.752 18.536 12 18.536 12 18.536s-5.752 0-7.554-.465A2.91 2.91 0 0 1 2.4 16.001C2.2 14.829 2.2 12.158 2.2 12s0-2.827.2-3.999a2.91 2.91 0 0 1 2.046-2.072C6.248 5.464 12 5.464 12 5.464s5.752 0 7.554.465a2.91 2.91 0 0 1 2.046 2.072zm-11.4 7.6 6.4-3.6-6.4-3.6v7.2z"/></svg>
          <span data-guide-video-label>Watch Video Guide</span>
        </a>
      </section>
      <!-- END NEW VIDEO CTA -->

      <p class="guide-foot">
        Something here not matching what the app does? That is a bug — tell us.
      </p>
    </div>
  `);

  /* The thresholds are read from the server rather than written into the copy.
     A guide that says "1,000 coins" while the database wants something else is
     worse than no guide, and this page will outlive the current numbers. */
  (async () => {
    const s = await summary();
    const box = el.querySelector('[data-nums]');
    if (!box) return;

    box.innerHTML = `
      <div class="guide-num">
        <span class="guide-num-v u-num">${num.format(s.minCoins ?? 1000)}</span>
        <span class="guide-num-l">coins to swap</span>
      </div>
      <div class="guide-num">
        <span class="guide-num-v u-num">${num.format(s.minStreak ?? 7)}</span>
        <span class="guide-num-l">day streak needed</span>
      </div>
      <div class="guide-num">
        <span class="guide-num-v u-num">₦${num.format(s.nairaPer1000 ?? 0)}</span>
        <span class="guide-num-l">per 1,000 coins</span>
      </div>
    `;
  })();

  const off = on(el, 'click', '[data-toggle]', (_e, btn) => {
    const sec = el.querySelector(`[data-sec="${btn.dataset.toggle}"]`);
    sec?.classList.toggle('is-open');
  });

  /* Fill the video button from `app_links`, or leave it hidden.
     Async and non-blocking: the guide is readable the instant it opens, and
     the button appears a moment later if there is one to show. */
  let alive = true;
  appLink('guide_video').then((link) => {
    if (!alive || !link) return;
    const a = el.querySelector('[data-guide-video]');
    if (!a) return;
    a.href = link.url;
    const label = a.querySelector('[data-guide-video-label]');
    if (label) label.textContent = link.label;
    /* `hidden` would do nothing here: this anchor carries an inline
       `display`, and an inline style beats the browser's own
       `[hidden] { display: none }`. Setting display directly is the only
       thing that actually works. */
    a.style.display = 'inline-flex';
  });

  return {
    el,
    dispose() { alive = false; off(); },
  };
}
