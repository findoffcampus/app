/**
 * Calculator views.
 *
 * Each is a full screen in the services stack rather than an accordion row —
 * they get the whole pane, so results have room to be read and the inputs are
 * comfortable on a phone.
 */

import { h, on } from '../../ui/dom.js';
import { computeCGPA, GRADE_POINTS } from '../tools/cgpa.js';
import { computeAggregate, OLEVEL_GRADES, JAMB_MAX, WEIGHTS } from '../tools/aggregate.js';

function options(list, selected) {
  return list
    .map((g) => `<option value="${g}"${g === selected ? ' selected' : ''}>${g}</option>`)
    .join('');
}

function resultCard({ value, label, rows = [], warning = null }) {
  return `
    <div class="result">
      <div class="result-value u-num">${value}</div>
      <div class="result-label">${label}</div>
      ${rows.length ? `<div class="result-break">${
        rows.map(([k, v]) => `<div><span>${k}</span><span class="u-num">${v}</span></div>`).join('')
      }</div>` : ''}
    </div>
    ${warning ? `<p class="note note-warn">${warning}</p>` : ''}
  `;
}

/* ------------------------------------------------------------ aggregate -- */

export function aggregateView() {
  const rows = Array.from({ length: 5 }, (_, i) => `
    <div class="grade-row">
      <input class="input" type="text" placeholder="Subject ${i + 1}" autocomplete="off" data-subject>
      <select class="select" data-olevel aria-label="Grade ${i + 1}">${options(OLEVEL_GRADES, 'C6')}</select>
    </div>`).join('');

  const el = h(`
    <div class="sv">
      <div class="field">
        <label for="jamb-score">JAMB / UTME score</label>
        <input class="input" id="jamb-score" type="number" inputmode="numeric"
               min="0" max="${JAMB_MAX}" placeholder="out of ${JAMB_MAX}" data-jamb autocomplete="off">
      </div>

      <div class="field">
        <label>Best five O'level grades</label>
        ${rows}
      </div>

      <div class="btn-row">
        <button class="btn btn-primary" data-calc>Calculate</button>
        <button class="btn btn-ghost" data-reset>Reset</button>
      </div>

      <div data-out></div>

      <p class="note">
        Weighting: JAMB ${WEIGHTS.jamb}% + O'level ${WEIGHTS.olevel}%. Universities revise this
        most years — check the current OAU brochure before relying on it for a course choice.
      </p>
    </div>
  `);

  const out = el.querySelector('[data-out]');

  const offCalc = on(el, 'click', '[data-calc]', () => {
    const r = computeAggregate({
      jambScore: el.querySelector('[data-jamb]').value,
      olevelGrades: [...el.querySelectorAll('[data-olevel]')].map((s) => s.value),
    });

    out.innerHTML = r
      ? resultCard({
          value: r.aggregate,
          label: 'Aggregate score',
          rows: [
            ['From JAMB', r.jambPart],
            [`From O'level (${r.usedGrades.length} subjects)`, r.olevelPart],
          ],
          warning: r.warning,
        })
      : '<p class="note note-warn">Enter a valid JAMB score first.</p>';
  });

  const offReset = on(el, 'click', '[data-reset]', () => {
    el.querySelectorAll('input').forEach((i) => { i.value = ''; });
    out.innerHTML = '';
  });

  return { el, dispose: () => { offCalc(); offReset(); } };
}

/* ----------------------------------------------------------------- cgpa -- */

export function cgpaView() {
  const grades = Object.keys(GRADE_POINTS);
  const rows = Array.from({ length: 8 }, (_, i) => `
    <div class="grade-row">
      <input class="input" type="number" inputmode="numeric" min="1" max="12"
             placeholder="Units — course ${i + 1}" data-units autocomplete="off">
      <select class="select" data-grade aria-label="Grade ${i + 1}">${options(grades, 'A')}</select>
    </div>`).join('');

  const el = h(`
    <div class="sv">
      <div class="field">
        <label>Course units and grades</label>
        ${rows}
      </div>

      <div class="btn-row">
        <button class="btn btn-primary" data-calc>Calculate</button>
        <button class="btn btn-ghost" data-reset>Reset</button>
      </div>

      <div data-out></div>

      <p class="note">5-point scale: A=5, B=4, C=3, D=2, E=1, F=0. Blank rows are ignored.</p>
    </div>
  `);

  const out = el.querySelector('[data-out]');

  const offCalc = on(el, 'click', '[data-calc]', () => {
    const r = computeCGPA(
      [...el.querySelectorAll('.grade-row')].map((row) => ({
        units: row.querySelector('[data-units]').value,
        grade: row.querySelector('[data-grade]').value,
      }))
    );

    out.innerHTML = r
      ? resultCard({
          value: r.cgpa.toFixed(2),
          label: r.classLabel,
          rows: [['Total units', r.totalUnits], ['Total grade points', r.totalPoints]],
        })
      : '<p class="note note-warn">Enter at least one course with units.</p>';
  });

  const offReset = on(el, 'click', '[data-reset]', () => {
    el.querySelectorAll('input').forEach((i) => { i.value = ''; });
    out.innerHTML = '';
  });

  return { el, dispose: () => { offCalc(); offReset(); } };
}

/* --------------------------------------------------------- placeholders -- */

export function placeholderView({ title, body }) {
  return {
    el: h(`
      <div class="sv">
        <div class="empty">
          <h4>${title}</h4>
          <p>${body}</p>
        </div>
      </div>
    `),
  };
}
