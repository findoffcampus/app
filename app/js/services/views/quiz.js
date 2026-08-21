/**
 * The GST challenge — a CBT, graded by the server.
 *
 * Built on the existing engine (`cbt/engine.js`) and timer (`cbt/timer.js`)
 * rather than a new one. The good parts of the original are kept: the question
 * map with answered/current state, the absolute-deadline clock that survives a
 * backgrounded tab, and the result card at the end.
 *
 * WHAT IS DIFFERENT, AND WHY IT HAS TO BE.
 *
 * The original graded in the browser: it held `correct` on every question,
 * compared locally, and wrote `score * 2` to the database as coins. That was
 * fine while coins were a scoreboard. Coins now convert to cash, so the browser
 * holding the answer key is a free-money button.
 *
 * So this screen never sees an answer. It collects CHOICES, posts them once,
 * and renders whatever verdict comes back. The engine is run with reveal
 * turned off and no local grader, which means:
 *
 *   - a question object here genuinely has no `correct` field to leak
 *   - nothing is marked right or wrong until the paper is submitted
 *   - the score on the result card is the server's number, not a local tally
 *
 * The answer key arrives afterwards, from `attempt_review()`, which only
 * returns anything once your own attempt has been submitted.
 */

import { h, on, esc, num } from '../../ui/dom.js';
import { createQuizSession, gradeBand } from '../cbt/engine.js';
import { createTimer } from '../cbt/timer.js';
import {
  startAttempt, questions as loadQuestions, submitQuiz, attemptReview, myAttempt,
} from '../data.js';

const ARROW = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
  stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`;

export function quizView({ challenge, router }) {
  const el = h('<div class="sv" data-quiz></div>');
  let alive = true;
  let timer = null;
  let session = null;
  let bank = [];
  let disposers = [];

  const $ = (s) => el.querySelector(s);
  const setScreen = (html) => {
    disposers.forEach((d) => d());
    disposers = [];
    el.innerHTML = html;
  };

  /* ============================================================== gate == */

  function codeScreen(message) {
    setScreen(`
      <section class="sv-card">
        <p class="poll-q">${esc(challenge.title)}</p>
        <p class="poll-sub">${esc(challenge.subtitle ?? '')}</p>

        <div class="qz-facts">
          <span>${challenge.duration_mins ?? 10} minutes</span>
          <span>${num.format(challenge.coin_award)} coins at 100%</span>
        </div>

        <p class="qz-explain">
          You get the percentage you score, as coins. Half the paper is half the
          coins. One attempt only, so there is no second run at it.
        </p>

        <label class="qz-code-label" for="qz-code">Code for today</label>
        <input class="qz-code" id="qz-code" type="text" inputmode="latin"
               autocomplete="off" autocapitalize="characters"
               placeholder="e.g. OAU2026" maxlength="24">

        <p class="qz-err" data-err>${message ? esc(message) : ''}</p>

        <button class="ch-cta" data-start><span>Start challenge</span>${ARROW}</button>
      </section>
    `);

    const input = $('.qz-code');
    input.focus();

    disposers.push(on(el, 'click', '[data-start]', async (_e, btn) => {
      const code = input.value.trim();
      if (!code) { $('[data-err]').textContent = 'Enter the code for today.'; return; }

      btn.disabled = true;
      $('[data-err]').textContent = '';
      try {
        await startAttempt(challenge.id, code);
        await begin();
      } catch (err) {
        btn.disabled = false;
        $('[data-err]').textContent = err.message || 'That code was not accepted.';
      }
    }));

    disposers.push(on(el, 'keydown', '.qz-code', (e) => {
      if (e.key === 'Enter') $('[data-start]')?.click();
    }));
  }

  /* ============================================================== paper == */

  async function begin() {
    bank = await loadQuestions(challenge.id);
    if (!alive) return;

    if (!bank.length) {
      setScreen('<section class="sv-card"><p class="sv-hint">This challenge has no questions yet.</p></section>');
      return;
    }

    /* No grader is passed, and reveal is off. The engine therefore cannot mark
       anything right or wrong locally — which is the point. It is being used
       purely as a navigation and answer-collection state machine here. */
    session = createQuizSession({
      questions: bank.map((q) => ({
        id: q.id,
        q: q.prompt,
        options: Array.isArray(q.options) ? q.options : JSON.parse(q.options),
      })),
      grade: async () => ({ correct: false }),   // never consulted for display
      revealAnswers: false,
    });

    const mins = challenge.duration_mins ?? 10;
    timer = createTimer({
      durationMinutes: mins,
      onTick: ({ label, seconds }) => {
        const node = $('[data-time]');
        if (!node) return;
        node.textContent = label;
        node.classList.toggle('is-urgent', seconds <= 60);
      },
      onExpire: () => submit(true),
    });

    paperScreen();
    timer.start();
  }

  function paperScreen() {
    setScreen(`
      <section class="sv-card qz">
        <header class="qz-top">
          <span class="qz-count">Q<span data-num>1</span> of ${bank.length}</span>
          <span class="qz-time" data-time>--:--</span>
        </header>

        <div class="qz-map" data-map></div>
        <p class="qz-prompt" data-prompt></p>
        <div class="qz-options" data-opts></div>

        <footer class="qz-foot">
          <button class="qz-nav" data-prev>Back</button>
          <button class="qz-nav is-primary" data-next>Next</button>
        </footer>

        <button class="ch-cta" data-submit><span>Submit paper</span>${ARROW}</button>
        <p class="qz-err" data-err></p>
      </section>
    `);

    disposers.push(on(el, 'click', '[data-choice]', (_e, btn) => {
      // Recorded locally and sent all at once. Nothing is marked here.
      session.select(Number(btn.dataset.choice));
      render();
    }));
    disposers.push(on(el, 'click', '[data-jump]', (_e, btn) => {
      session.jumpTo(Number(btn.dataset.jump)); render();
    }));
    disposers.push(on(el, 'click', '[data-prev]', () => { session.prev(); render(); }));
    disposers.push(on(el, 'click', '[data-next]', () => { session.next(); render(); }));
    disposers.push(on(el, 'click', '[data-submit]', () => confirmSubmit()));

    render();
  }

  function render() {
    if (!alive || !session) return;

    const q = session.question();
    const chosen = session.answerFor()?.choice;

    $('[data-num]').textContent = String(q.number);
    $('[data-prompt]').textContent = q.q;

    $('[data-opts]').innerHTML = q.options.map((opt, i) => `
      <button class="qz-opt ${chosen === i ? 'is-chosen' : ''}" data-choice="${i}">
        <span class="qz-letter">${'ABCDEFGH'[i]}</span>
        <span class="qz-opt-text">${esc(opt)}</span>
      </button>
    `).join('');

    /* The question map is the single most useful thing the original engine
       had: at a glance, what is answered and what is left. */
    $('[data-map]').innerHTML = session.map().map((m) => `
      <button class="qz-dot ${m.answered ? 'is-answered' : ''} ${m.current ? 'is-current' : ''}"
              data-jump="${m.index}" aria-label="Question ${m.number}">${m.number}</button>
    `).join('');

    $('[data-prev]').disabled = session.index === 0;
    $('[data-next]').disabled = session.isLast();
  }

  function confirmSubmit() {
    const s = session.stats();
    if (s.left > 0 &&
        !confirm(`${s.left} question${s.left === 1 ? '' : 's'} still unanswered. Submit anyway?`)) {
      return;
    }
    submit(false);
  }

  /* ============================================================= submit == */

  let submitting = false;

  async function submit(auto) {
    if (submitting || !alive) return;
    submitting = true;
    timer?.stop();

    // Choices only. The server holds the key and decides what they were worth.
    const responses = [];
    for (let i = 0; i < bank.length; i += 1) {
      const a = session.answerFor(i);
      if (a) responses.push({ question_id: bank[i].id, choice: a.choice });
    }

    setScreen('<section class="sv-card"><p class="sv-hint">Marking your paper…</p></section>');

    try {
      const result = await submitQuiz(challenge.id, responses);
      if (!alive) return;
      resultScreen(result, auto);
    } catch (err) {
      if (!alive) return;
      /* A failed submit must not eat the paper. If the attempt was already
         recorded server-side, show that result rather than an error. */
      const existing = await myAttempt(challenge.id);
      if (existing?.submitted_at) {
        resultScreen({
          score: existing.score, total: existing.total,
          percentage: existing.percentage, coins: existing.coins_awarded,
        }, auto);
      } else {
        setScreen(`<section class="sv-card">
          <p class="qz-err">${esc(err.message || 'Could not submit your paper.')}</p>
        </section>`);
      }
    }
  }

  function resultScreen(r, auto) {
    const band = gradeBand(r.percentage ?? 0);

    setScreen(`
      <section class="sv-card qz-result">
        ${auto ? '<p class="qz-auto">Time ran out — your paper was submitted automatically.</p>' : ''}

        <div class="qz-badge is-${band.tone}">${band.badge}</div>
        <p class="qz-band">${esc(band.title)}</p>

        <p class="qz-score u-num">${r.score}<span>/${r.total}</span></p>
        <p class="qz-pct u-num">${r.percentage}%</p>

        <div class="qz-earned">
          <span class="qz-earned-num u-num">+${num.format(r.coins ?? 0)}</span>
          <span class="qz-earned-lbl">coins earned</span>
        </div>

        <p class="qz-explain">
          You earned your percentage of ${num.format(challenge.coin_award)} coins.
          Coins were credited by the server, not by this device.
        </p>

        <button class="ch-cta" data-review><span>Go through the answers</span>${ARROW}</button>
        <button class="qz-nav" data-home>Back to tools</button>
      </section>
    `);

    disposers.push(on(el, 'click', '[data-home]', () => router.back()));
    disposers.push(on(el, 'click', '[data-review]', () => reviewScreen()));
  }

  /* ============================================================= review == */

  async function reviewScreen() {
    setScreen('<section class="sv-card"><p class="sv-hint">Loading the answers…</p></section>');

    // Only returns rows once your own attempt is submitted — enforced in SQL.
    const key = await attemptReview(challenge.id);
    if (!alive) return;

    const byId = new Map(key.map((k) => [k.question_id, k]));

    setScreen(`
      <section class="sv-card">
        <h3 class="sv-eyebrow">The answers</h3>
        <div class="qz-review">
          ${bank.map((q, i) => {
            const k = byId.get(q.id);
            const opts = Array.isArray(q.options) ? q.options : JSON.parse(q.options);
            const mine = session?.answerFor(i)?.choice;
            const right = k?.correct_index;
            const got = mine === right;

            return `
              <article class="rv ${mine == null ? 'is-skipped' : got ? 'is-right' : 'is-wrong'}">
                <p class="rv-q"><span class="u-num">${i + 1}.</span> ${esc(q.prompt)}</p>
                <p class="rv-line">
                  <span class="rv-lbl">Correct</span>
                  <span class="rv-val">${esc(opts[right] ?? '—')}</span>
                </p>
                ${mine != null && !got ? `
                  <p class="rv-line is-wrong">
                    <span class="rv-lbl">You said</span>
                    <span class="rv-val">${esc(opts[mine])}</span>
                  </p>` : ''}
                ${mine == null ? '<p class="rv-line"><span class="rv-lbl">You skipped this</span></p>' : ''}
                ${k?.explanation ? `<p class="rv-why">${esc(k.explanation)}</p>` : ''}
              </article>
            `;
          }).join('')}
        </div>
        <button class="qz-nav" data-home>Back to tools</button>
      </section>
    `);

    disposers.push(on(el, 'click', '[data-home]', () => router.back()));
  }

  /* =============================================================== boot == */

  (async () => {
    // Already sat it? Go straight to the result rather than asking for a code
    // that will be refused.
    const prior = await myAttempt(challenge.id);
    if (!alive) return;

    if (prior?.submitted_at) {
      bank = await loadQuestions(challenge.id).catch(() => []);
      resultScreen({
        score: prior.score, total: prior.total,
        percentage: prior.percentage, coins: prior.coins_awarded,
      }, false);
      return;
    }

    codeScreen('');
  })();

  return {
    el,
    dispose() {
      alive = false;
      timer?.stop();
      disposers.forEach((d) => d());
    },
  };
}
