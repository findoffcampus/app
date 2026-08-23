/**
 * OAU aggregate calculator.
 *
 * The screen is built around one observation: most of the people using this a
 * few days before Post-UTME do not have a Post-UTME score yet, and for them an
 * aggregate is not the answer — it is out of 60 and means nothing next to a
 * cut-off of 81. What they want is the inversion, "you need 27 out of 40", and
 * that is what the hero number shows until a real score exists.
 *
 * Everything recalculates as you type. There is no Calculate button, because
 * the slider makes one meaningless: the whole point of dragging it is watching
 * the aggregate and the chance move with it.
 *
 * The form renders instantly. Only the cut-off table waits on a fetch, and it
 * degrades to "cut-off history unavailable" rather than blocking the maths,
 * which is local and cannot fail.
 */

import { h, on, esc } from '../../ui/dom.js';
import { byFaculty, findCourse, slotsFor } from '../data/oau-courses.js';
import { STATES, tracksFor, TRACK_LABEL } from '../data/oau-states.js';
import { OTHER_SUBJECTS } from '../data/oau-subjects.js';
import {
  computeAggregate, postUtmeNeededFor, aggregateWith,
  OLEVEL_GRADES, OLEVEL_POINTS,
  JAMB_MAX, POST_UTME_MAX, WEIGHTS, AGGREGATE_FLOOR,
} from '../tools/aggregate.js';
import { loadCutoffs, historyFor, chanceOf } from '../tools/oau-cutoffs.js';
import { shareResultCard } from '../tools/share-card.js';

const KEY_SEP = '||';

function courseOptions() {
  let html = '<option value="">Choose your course…</option>';
  for (const [faculty, list] of byFaculty()) {
    html += `<optgroup label="${esc(faculty)}">`;
    for (const c of list) {
      html += `<option value="${esc(c.faculty + KEY_SEP + c.name)}">${esc(c.name)}</option>`;
    }
    html += '</optgroup>';
  }
  return html;
}

function stateOptions() {
  return '<option value="">Choose your state…</option>'
    + STATES.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
}

/**
 * Options for one subject row.
 *
 * The course's own subjects lead, because they are the answer for almost
 * everybody, but every WAEC subject stays reachable underneath. OAU revises its
 * requirements without notice and this app is not the authority on them — a
 * student whose portal disagrees with our copy of the brochure has to be able to
 * enter what their portal actually says.
 */
function subjectOptions(slot) {
  const rest = OTHER_SUBJECTS.filter((s) => !slot.suggested.includes(s));
  const opt = (s) => `<option value="${esc(s)}"${
    s === slot.subject ? ' selected' : ''}>${esc(s)}</option>`;

  return `<optgroup label="Used for this course">${slot.suggested.map(opt).join('')}</optgroup>`
       + `<optgroup label="Any other subject">${rest.map(opt).join('')}</optgroup>`;
}

function gradeOptions(selected) {
  return '<option value="">Grade</option>'
    + OLEVEL_GRADES.map((g) => {
      const fail = OLEVEL_POINTS[g] === null;
      return `<option value="${g}"${g === selected ? ' selected' : ''}>`
           + `${g}${fail ? ' ✕' : ''}</option>`;
    }).join('');
}

/* ------------------------------------------------------------------ view -- */

export function aggregateView() {
  const el = h(`
    <div class="sv ag">

      <div class="field">
        <label for="ag-course">Course</label>
        <select class="select" id="ag-course" data-course>${courseOptions()}</select>
      </div>

      <div class="field">
        <label for="ag-state">State of origin</label>
        <select class="select" id="ag-state" data-state>${stateOptions()}</select>
        <p class="ag-track" data-track hidden></p>
      </div>

      <div class="field">
        <label for="ag-jamb">UTME score</label>
        <input class="input" id="ag-jamb" type="number" inputmode="numeric" min="0"
               max="${JAMB_MAX}" placeholder="out of ${JAMB_MAX}" data-jamb autocomplete="off">
      </div>

      <section class="ag-block" data-olevel-block hidden>
        <div class="ag-block-head">
          <h4 class="ag-block-title">O&rsquo;level — five subjects</h4>
          <span class="ag-block-hint" data-olevel-hint></span>
        </div>
        <div data-olevel></div>
        <p class="note" data-olevel-note hidden></p>
      </section>

      <section class="ag-block" data-pu-block hidden>
        <div class="ag-block-head">
          <h4 class="ag-block-title">Post-UTME</h4>
          <button class="ag-toggle" data-pu-toggle type="button">I have my score</button>
        </div>

        <div class="ag-slider-wrap" data-pu-slider-wrap>
          <input class="ag-slider" type="range" min="0" max="${POST_UTME_MAX}" step="1"
                 value="0" data-pu-slider aria-label="Post-UTME score to try">
          <div class="ag-slider-scale">
            <span>0</span><span data-pu-read class="u-num">0</span><span>${POST_UTME_MAX}</span>
          </div>
          <p class="ag-block-hint">Drag to see what each score would give you.</p>
        </div>

        <div class="field" data-pu-exact hidden>
          <input class="input" type="number" inputmode="numeric" min="0" max="${POST_UTME_MAX}"
                 placeholder="out of ${POST_UTME_MAX}" data-pu-input autocomplete="off">
        </div>
      </section>

      <div data-out>
        <p class="sv-hint">Pick your course, your state and your UTME score to begin.</p>
      </div>

      <p class="note">
        OAU scores admission out of 100: UTME ÷ 8 (${WEIGHTS.jamb} max), Post-UTME as
        scored (${WEIGHTS.postUtme} max), and your five O&rsquo;level subjects as points
        ÷ 5 (${WEIGHTS.olevel} max). Enter your grades exactly as they appear on your
        JAMB/OAU portal, whether they came from one sitting or two. Subjects are filled
        in from the OAU brochure to save you time — swap any of them for what you
        actually sat. Requirements change, and your portal is the last word, not us.
      </p>
    </div>
  `);

  const $ = (s) => el.querySelector(s);
  const out = $('[data-out]');
  const olevelBox = $('[data-olevel]');

  /* --------------------------------------------------------------- state -- */

  let course = null;
  let table = null;         // cut-off JSON, once it lands
  let lastPainted = null;   // what the share card would draw right now
  let tableError = null;
  let haveExactScore = false;

  /* Kick the fetch off as soon as the screen opens rather than when the first
     result is due — by the time anyone has picked a course and typed a UTME
     score it has long since landed, so the result never waits. */
  loadCutoffs()
    .then((t) => { table = t; paint(); })
    .catch((e) => { tableError = e.message; paint(); });

  /* ------------------------------------------------------------ o'level -- */

  function renderOlevel() {
    if (!course) {
      $('[data-olevel-block]').hidden = true;
      return;
    }

    const slots = slotsFor(course);
    $('[data-olevel-block]').hidden = false;

    $('[data-olevel-hint]').textContent = 'Autofilled — all editable';

    olevelBox.innerHTML = slots.map((slot, i) => {
      const subject = slot.locked
        ? `<span class="ag-locked" title="Every OAU course requires English">
             ${esc(slot.subject)}
           </span>`
        : `<select class="select ag-subject" data-subject aria-label="Subject ${i + 1}">
             ${slot.subject ? '' : '<option value="">Choose subject…</option>'}
             ${subjectOptions(slot)}
           </select>`;

      return `
        <div class="ag-row" data-slot="${i}" data-subject-name="${esc(slot.subject ?? '')}">
          ${subject}
          <select class="select ag-grade" data-grade aria-label="Grade ${i + 1}">
            ${gradeOptions('')}
          </select>
        </div>`;
    }).join('');

    const note = $('[data-olevel-note]');
    const messages = [];
    if (course.inferred) {
      messages.push('This course is not listed separately in the OAU brochure, so the '
                  + 'requirements shown are the standard pattern for its faculty. Check '
                  + 'the brochure before relying on the subject list.');
    }
    if (course.note) messages.push(course.note);

    note.hidden = !messages.length;
    note.className = course.inferred ? 'note note-warn' : 'note';
    note.textContent = messages.join(' ');

    syncDuplicates();
  }

  /* Two open slots drawing on the same pool must not land on the same subject —
     "any 2 from" means two different ones. Rather than validating after the
     fact and scolding, the option simply disappears from the other select. */
  function syncDuplicates() {
    const rows = [...olevelBox.querySelectorAll('[data-slot]')];
    const chosen = new Set(
      rows.map((r) => r.querySelector('[data-subject]')?.value || r.dataset.subjectName)
          .filter(Boolean),
    );

    for (const row of rows) {
      const sel = row.querySelector('[data-subject]');
      if (!sel) continue;
      for (const opt of sel.options) {
        if (!opt.value) continue;
        opt.hidden = opt.value !== sel.value && chosen.has(opt.value);
      }
    }
  }

  function currentGrades() {
    return [...olevelBox.querySelectorAll('[data-grade]')].map((s) => s.value);
  }

  /* ---------------------------------------------------------- the result -- */

  function read() {
    const state = $('[data-state]').value;
    const jamb = $('[data-jamb]').value;

    const subjectsPicked = [...olevelBox.querySelectorAll('[data-slot]')]
      .every((r) => (r.querySelector('[data-subject]')
        ? r.querySelector('[data-subject]').value !== ''
        : true));

    const postUtme = haveExactScore ? $('[data-pu-input]').value : null;

    return { state, jamb, subjectsPicked, postUtme };
  }

  function paint() {
    const { state, jamb, subjectsPicked, postUtme } = read();

    if (!course) {
      out.innerHTML = '<p class="sv-hint">Pick your course to begin.</p>';
      return;
    }

    const r = computeAggregate({ jamb, postUtme, grades: currentGrades() });

    $('[data-pu-block]').hidden = !(r.ok && subjectsPicked);

    if (!r.ok || !subjectsPicked) {
      const missing = [...r.problems];
      if (!subjectsPicked) missing.unshift('Choose the subjects you are using.');
      if (!state) missing.push('Choose your state of origin — catchment and ELDS '
                            + 'cut-offs are much lower than merit.');
      out.innerHTML = `<ul class="ag-todo">${
        missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`;
      return;
    }

    const history = table
      ? historyFor(table, course.faculty, course.name, state)
      : null;

    lastPainted = { result: r, history, state };
    out.innerHTML = resultHtml(r, history, state);

    // The slider starts exactly at the score needed to clear the cut-off, so
    // the first thing it shows is the answer rather than zero.
    const slider = $('[data-pu-slider]');
    if (slider && !haveExactScore && history?.latest) {
      const need = postUtmeNeededFor(r.secured, history.latest.target.value);
      if (need.status === 'reachable' && Number(slider.value) === 0) {
        slider.value = String(need.needed);
      }
    }
    if (!haveExactScore) paintLive();
  }

  function resultHtml(r, history, state) {
    const target = history?.latest?.target ?? null;
    const need = target ? postUtmeNeededFor(r.secured, target.value) : null;

    /* ---- hero ---- */
    let hero;
    if (r.aggregate !== null) {
      hero = `
        <div class="ag-hero">
          <div class="ag-hero-val u-num" data-live-agg>${r.aggregate.toFixed(2)}</div>
          <div class="ag-hero-lbl">Your aggregate, out of 100</div>
        </div>`;
    } else if (need?.status === 'reachable') {
      hero = `
        <div class="ag-hero">
          <div class="ag-hero-val u-num">${need.needed}<span>/${POST_UTME_MAX}</span></div>
          <div class="ag-hero-lbl">
            What you need in Post-UTME to reach the ${esc(target.label)} cut-off
            for ${esc(history.latest.label)}
          </div>
        </div>`;
    } else if (need?.status === 'already') {
      hero = `
        <div class="ag-hero is-good">
          <div class="ag-hero-val u-num">Already there</div>
          <div class="ag-hero-lbl">
            Your UTME and O&rsquo;level alone clear the ${esc(target.label)} cut-off for
            ${esc(history.latest.label)}. Post-UTME only adds to it.
          </div>
        </div>`;
    } else if (need?.status === 'impossible') {
      hero = `
        <div class="ag-hero is-bad">
          <div class="ag-hero-val u-num">${r.ceiling.toFixed(2)}</div>
          <div class="ag-hero-lbl">
            Your best possible aggregate, with a perfect ${POST_UTME_MAX} in Post-UTME.
            Last year&rsquo;s ${esc(target.label)} cut-off was ${target.value}.
          </div>
        </div>`;
    } else {
      hero = `
        <div class="ag-hero">
          <div class="ag-hero-val u-num">${r.secured.toFixed(2)}<span>/60</span></div>
          <div class="ag-hero-lbl">Banked from UTME and O&rsquo;level, before Post-UTME</div>
        </div>`;
    }

    /* ---- breakdown ---- */
    const rows = [
      [`UTME (${$('[data-jamb]').value} ÷ 8)`, r.jamb.toFixed(2), WEIGHTS.jamb, ''],
      ['O&rsquo;level (5 subjects ÷ 5)', r.olevel.toFixed(2), WEIGHTS.olevel, ''],
      ['Post-UTME', r.postUtme === null ? '—' : r.postUtme.toFixed(2), WEIGHTS.postUtme,
       ' data-live-pu'],
    ];

    const breakdown = `
      <div class="ag-break">
        ${rows.map(([k, v, max, attr]) => `
          <div class="ag-break-row">
            <span>${k}</span>
            <span class="u-num"><b${attr}>${v}</b> <em>/ ${max}</em></span>
          </div>`).join('')}
      </div>`;

    /* ---- live band, only meaningful once a score exists ---- */
    const chance = r.aggregate !== null ? chanceOf(r.aggregate, history) : null;

    const live = history?.latest ? `
      <div class="ag-live" data-live-box${chance ? ` data-band="${esc(chance.band)}"` : ''}>
        <div class="ag-live-main">
          <span class="ag-live-pct u-num" data-live-pct>${chance ? `${chance.pct}%` : '—'}</span>
          <span class="ag-live-band" data-live-band>${chance ? esc(chance.band) : ''}</span>
        </div>
        <div class="ag-live-sub" data-live-sub>
          ${chance ? esc(marginText(chance)) : 'Enter or try a Post-UTME score.'}
        </div>
        <div class="ag-live-bar"><i data-live-fill style="width:${chance ? chance.pct : 0}%"></i></div>
      </div>` : '';

    /* ---- cut-off history ---- */
    let cutoffs;
    if (tableError) {
      cutoffs = `<p class="note note-warn">Cut-off history unavailable — ${esc(tableError)}.
                 Your aggregate above is still correct.</p>`;
    } else if (!history) {
      cutoffs = '<p class="sv-hint">Loading cut-off history…</p>';
    } else {
      const trackNote = state
        ? tracksFor(state).map((t) => TRACK_LABEL[t]).join(' + ')
        : 'Merit only — no state chosen';

      cutoffs = `
        <div class="ag-cuts">
          <div class="ag-cuts-head">
            <h4 class="ag-block-title">Cut-off history</h4>
            <span class="ag-block-hint">${esc(trackNote)}</span>
          </div>
          <table class="ag-table">
            <thead><tr><th>Session</th><th>Merit</th><th>Yours</th></tr></thead>
            <tbody>
              ${history.rows.map((row) => `
                <tr>
                  <td>${esc(row.label)}</td>
                  <td class="u-num">${row.merit === null ? '—' : row.merit}</td>
                  <td class="u-num ${row.target ? 'is-yours' : ''}">
                    ${row.target ? row.target.value : 'no data'}
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
          ${history.movement !== null ? `
            <p class="ag-block-hint">${
              history.movement === 0
                ? 'Your applicable cut-off was identical in both sessions.'
                : `Your applicable cut-off moved ${history.movement > 0 ? 'up' : 'down'} `
                  + `${Math.abs(history.movement)} `
                  + `point${Math.abs(history.movement) === 1 ? '' : 's'} `
                  + 'between the two sessions.'
            }</p>` : ''}
        </div>`;
    }

    const floorNote = r.aggregate !== null && r.aggregate < AGGREGATE_FLOOR
      ? `<p class="note note-warn">OAU does not admit below an aggregate of
         ${AGGREGATE_FLOOR} on any track.</p>`
      : '';

    const share = `
      <div class="ag-share">
        <button class="btn btn-primary" data-share type="button">Share this result</button>
        <p class="ag-block-hint">
          Saves a picture you can post straight into a group chat.
        </p>
      </div>`;

    return hero + breakdown + live + cutoffs + floorNote + share;
  }

  function marginText(c) {
    if (c.margin >= 0) {
      return `${c.margin.toFixed(2)} above the ${c.trackLabel} cut-off of ${c.target} `
           + `(${c.sessionLabel})`;
    }
    return `${Math.abs(c.margin).toFixed(2)} below the ${c.trackLabel} cut-off of `
         + `${c.target} (${c.sessionLabel})`;
  }

  /* The slider fires continuously while a thumb is dragged, so it touches only
     the handful of nodes whose numbers change. Rebuilding the result card on
     every input event would rewrite a table sixty times a second for no reason
     — and on the mid-range Android these users have, that is what turns a
     smooth drag into a stuttering one. */
  function paintLive() {
    const slider = $('[data-pu-slider]');
    const box = out.querySelector('[data-live-box]');
    if (!slider) return;

    const value = Number(slider.value);
    const readout = $('[data-pu-read]');
    if (readout) readout.textContent = String(value);

    const r = computeAggregate({ jamb: $('[data-jamb]').value, grades: currentGrades() });
    if (!r.ok || !box) return;

    const agg = aggregateWith(r.secured, value);
    const history = table
      ? historyFor(table, course.faculty, course.name, $('[data-state]').value)
      : null;
    const c = chanceOf(agg, history);
    if (!c) return;

    box.querySelector('[data-live-pct]').textContent = `${c.pct}%`;
    box.querySelector('[data-live-band]').textContent = c.band;
    box.querySelector('[data-live-sub]').textContent =
      `With ${value}/${POST_UTME_MAX}: aggregate ${agg.toFixed(2)} — ${marginText(c)}`;
    box.querySelector('[data-live-fill]').style.width = `${c.pct}%`;
    box.dataset.band = c.band;

    // The breakdown must not sit on "—" while the slider reads 36; the two are
    // describing the same hypothetical and disagreeing looks like a bug.
    const puCell = out.querySelector('[data-live-pu]');
    if (puCell) puCell.textContent = value.toFixed(2);
  }

  /* -------------------------------------------------------------- events -- */

  const offCourse = on(el, 'change', '[data-course]', (_e, sel) => {
    const [faculty, name] = sel.value.split(KEY_SEP);
    course = sel.value ? findCourse(faculty, name) : null;
    renderOlevel();
    const slider = $('[data-pu-slider]');
    if (slider) slider.value = '0';
    paint();
  });

  const offState = on(el, 'change', '[data-state]', (_e, sel) => {
    const badge = $('[data-track]');
    if (!sel.value) {
      badge.hidden = true;
    } else {
      const tracks = tracksFor(sel.value).filter((t) => t !== 'merit');
      badge.hidden = false;
      badge.textContent = tracks.length
        ? `${tracks.map((t) => TRACK_LABEL[t]).join(' and ')} — you are considered on `
          + 'this as well as merit, and the lower cut-off is the one that counts.'
        : 'Merit only — not an OAU catchment or ELDS state.';
      badge.classList.toggle('is-good', tracks.length > 0);
    }
    paint();
  });

  const offInput = on(el, 'input', '[data-jamb], [data-pu-input]', () => paint());

  const offSubject = on(el, 'change', '[data-subject]', () => { syncDuplicates(); paint(); });
  const offGrade = on(el, 'change', '[data-grade]', () => paint());

  const offSlider = on(el, 'input', '[data-pu-slider]', () => paintLive());

  const offShare = on(el, 'click', '[data-share]', async (_e, btn) => {
    if (!lastPainted || !course) return;

    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Preparing…';

    try {
      const { result, history, state } = lastPainted;
      const slider = $('[data-pu-slider]');
      const tried = !haveExactScore && slider ? Number(slider.value) : null;

      /* The card must show what the screen shows. With no real Post-UTME score
         the screen is displaying the slider's hypothetical, so the image has to
         carry the same number — two different figures for the same student is
         exactly the sort of thing that gets screenshotted and argued about. */
      const shown = result.aggregate !== null
        ? result.aggregate
        : (tried !== null ? aggregateWith(result.secured, tried) : null);

      const outcome = await shareResultCard({
        course: course.name,
        state,
        result,
        history,
        chance: shown !== null ? chanceOf(shown, history) : null,
        needed: history?.latest
          ? postUtmeNeededFor(result.secured, history.latest.target.value)
          : null,
        tried,
      }, `oau-aggregate-${course.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`);

      btn.textContent = outcome === 'saved' ? 'Saved to your device' : original;
    } catch (err) {
      btn.textContent = 'Could not create the image';
      console.error('share card failed:', err);
    } finally {
      btn.disabled = false;
      setTimeout(() => { btn.textContent = original; }, 2600);
    }
  });

  const offToggle = on(el, 'click', '[data-pu-toggle]', (_e, btn) => {
    haveExactScore = !haveExactScore;
    btn.textContent = haveExactScore ? 'I have not sat it yet' : 'I have my score';
    btn.classList.toggle('is-on', haveExactScore);
    $('[data-pu-slider-wrap]').hidden = haveExactScore;
    $('[data-pu-exact]').hidden = !haveExactScore;
    paint();
  });

  return {
    el,
    dispose() {
      offCourse(); offState(); offInput(); offSubject();
      offGrade(); offSlider(); offToggle(); offShare();
    },
  };
}
