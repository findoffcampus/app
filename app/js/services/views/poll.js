/**
 * Campus polls — vote once, watch it move, get paid if you were right.
 *
 * The rules the owner set, and where each one is actually enforced:
 *
 *   one vote, no edits    a primary key on (challenge_id, user_id) plus no
 *                         UPDATE or DELETE policy. This screen greys the
 *                         options out afterwards, but that is a courtesy —
 *                         the database is what refuses.
 *   coins only if you win  `resolve_poll()` pays the backers of the winning
 *                         option and nobody else. Nothing is paid while the
 *                         poll is open, so the screen must not imply it is.
 *   live session          the tally is public and refreshes while you watch;
 *                         a countdown says how long is left.
 *
 * RESULTS ARE VISIBLE BEFORE YOU VOTE, deliberately. Hiding them would make
 * the screen feel like a test rather than a live session, and the point of a
 * campus poll is watching the race. The cost is a bandwagon effect, which is
 * acceptable here and would not be in a real election.
 */

import { h, on, esc, num } from '../../ui/dom.js';
import { pollTallies, myVote, castVote, countdown, secondsLeft } from '../data.js';

const CHECK = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6"
  stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5 9.5 18 20 6.5"/></svg>`;

const TROPHY = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"
  stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0z"/>
  <path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/><path d="M12 14v3M9 20h6"/></svg>`;

export function pollView({ challenge }) {
  const el = h(`
    <div class="sv">
      <section class="sv-card">
        <p class="poll-q">${esc(challenge.title)}</p>
        ${challenge.subtitle ? `<p class="poll-sub">${esc(challenge.subtitle)}</p>` : ''}

        <div class="poll-bar">
          <span class="poll-clock" data-clock>—</span>
          <span class="poll-prize">${num.format(challenge.coin_award)} coins if you are right</span>
        </div>

        <div class="poll-options" data-options>
          <p class="sv-hint">Loading the race…</p>
        </div>

        <p class="poll-note" data-note></p>
      </section>
    </div>
  `);

  const $ = (s) => el.querySelector(s);
  let alive = true;
  let voted = null;          // option_id once cast
  let options = [];
  let busy = false;

  const closed = () => secondsLeft(challenge.closes_at) <= 0;
  const resolved = () => !!challenge.resolved_at;

  /* ------------------------------------------------------------ render -- */

  function paint() {
    const total = options.reduce((n, o) => n + o.votes, 0);
    const box = $('[data-options]');

    if (!options.length) {
      box.innerHTML = '<p class="sv-hint">This poll has no options yet.</p>';
      return;
    }

    /* Who is ahead, so the leader can be marked. Ties have no leader — with
       nobody ahead, crowning one of them on list order would be a lie. */
    const top = Math.max(...options.map((o) => o.votes));
    const leaders = options.filter((o) => o.votes === top && top > 0);
    const leaderId = leaders.length === 1 ? leaders[0].option_id : null;

    box.innerHTML = options.map((o, i) => {
      /* Percentages are of votes cast, and with zero votes every option is at
         zero rather than at 100/n — an empty race should look empty. */
      const pct = total ? Math.round((o.votes / total) * 100) : 0;
      const mine = voted === o.option_id;
      const won = challenge.winning_option_id === o.option_id;
      const leading = !resolved() && o.option_id === leaderId;

      /* Each option owns a colour, so four halls read as four things rather
         than one striped block. The colour identifies the candidate; it does
         NOT say who is doing well — that is what the leading state is for. */
      const tint = (i % 6) + 1;

      return `
        <button class="opt t-${tint} ${mine ? 'is-mine' : ''} ${won ? 'is-won' : ''} ${leading ? 'is-leading' : ''}"
                data-vote="${esc(o.option_id)}"
                ${voted || closed() ? 'disabled' : ''}>
          <span class="opt-fill" style="width:${pct}%"></span>
          <span class="opt-body">
            <span class="opt-name">
              ${esc(o.label)}
              ${leading ? '<span class="opt-tag is-leading">leading</span>' : ''}
              ${mine ? `<span class="opt-tag">${CHECK} your pick</span>` : ''}
              ${won ? `<span class="opt-tag is-won">${TROPHY} winner</span>` : ''}
            </span>
            ${o.subtitle ? `<span class="opt-sub">${esc(o.subtitle)}</span>` : ''}
          </span>
          <span class="opt-num">
            <span class="opt-pct u-num">${pct}%</span>
            <span class="opt-votes u-num">${num.format(o.votes)}</span>
          </span>
        </button>
      `;
    }).join('');

    const note = $('[data-note]');

    if (resolved()) {
      const iWon = voted && voted === challenge.winning_option_id;
      note.textContent = iWon
        ? `You backed the winner — ${num.format(challenge.coin_award)} coins are in your wallet.`
        : voted
          ? 'Your pick did not win this one. No coins from this poll.'
          : 'This poll has been settled.';
      note.className = `poll-note ${iWon ? 'is-good' : ''}`;
    } else if (closed()) {
      note.textContent = 'Voting has closed. Coins are paid once the result is confirmed.';
      note.className = 'poll-note';
    } else if (voted) {
      note.textContent = 'Your vote is locked in — it cannot be changed. '
        + 'Coins arrive if your pick wins.';
      note.className = 'poll-note';
    } else {
      note.textContent = `${num.format(total)} vote${total === 1 ? '' : 's'} so far. `
        + 'You get one, and it is final.';
      note.className = 'poll-note';
    }
  }

  /* -------------------------------------------------------------- load -- */

  async function load() {
    const [tallies, mine] = await Promise.all([
      pollTallies(challenge.id),
      myVote(challenge.id),
    ]);
    if (!alive) return;

    options = tallies;
    voted = mine?.option_id ?? null;
    paint();
  }

  load();

  /* A live session should look live. Polling rather than a websocket: the app
     speaks plain REST to Supabase, and a five-second refresh is honest about
     what this is without dragging a realtime client into the bundle for one
     screen. It stops as soon as the poll closes. */
  const poll = setInterval(async () => {
    if (!alive || busy) return;
    if (closed()) return;

    const tallies = await pollTallies(challenge.id);
    if (!alive || busy) return;
    options = tallies;
    paint();
  }, 5000);

  const tick = setInterval(() => {
    if (!alive) return;
    const left = secondsLeft(challenge.closes_at);
    const node = $('[data-clock]');
    node.textContent = left > 0 ? `${countdown(left)} left` : 'Voting closed';
    node.classList.toggle('is-urgent', left > 0 && left < 3600);
  }, 1000);

  /* ------------------------------------------------------------- vote -- */

  const off = on(el, 'click', '[data-vote]', async (_e, btn) => {
    if (busy || voted || closed() || btn.disabled) return;

    busy = true;
    const chosen = btn.dataset.vote;

    /* Show it immediately, then reconcile. A vote that appears to do nothing
       for a second on a slow connection gets tapped again, and the second tap
       is the one that produces an error message about already voting. */
    voted = chosen;
    const guess = options.map((o) => (o.option_id === chosen ? { ...o, votes: o.votes + 1 } : o));
    options = guess;
    paint();

    try {
      await castVote(challenge.id, chosen);
      if (navigator.vibrate) navigator.vibrate(12);
      busy = false;
      await load();                       // real numbers replace the guess
    } catch (err) {
      busy = false;
      voted = null;
      await load();
      const note = $('[data-note]');
      note.textContent = err.message || 'Could not record your vote.';
      note.className = 'poll-note is-bad';
    }
  });

  return {
    el,
    dispose() {
      alive = false;
      clearInterval(poll);
      clearInterval(tick);
      off();
    },
  };
}
