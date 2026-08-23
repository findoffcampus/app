/**
 * OAU admission aggregate — 50 : 40 : 10.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *   UTME       score out of 400, divided by 8          → up to 50 points
 *   Post-UTME  raw screening score, already out of 40   → up to 40 points
 *   O'level    five subjects as points, divided by 5    → up to 10 points
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * Two things about this file matter more than the arithmetic.
 *
 * FIRST: the aggregate of somebody who has not sat Post-UTME yet is out of 60,
 * not 100, and showing them "47.3" next to a cut-off of 72 is worse than saying
 * nothing. `secured` is deliberately a different field from `aggregate`, and
 * `aggregate` is null until a Post-UTME score exists. Callers cannot conflate
 * the two by accident.
 *
 * SECOND: `postUtmeNeededFor()` is the inversion, and it is the number an
 * aspirant days away from the exam actually wants — "you need 27 out of 40 to
 * reach last year's cut-off". It is plain arithmetic on purpose. No model is
 * consulted, so it works offline, instantly, and cannot invent a figure.
 */

export const WEIGHTS = {
  jamb: 50,       // max points carried by the UTME score
  postUtme: 40,   // max points carried by the Post-UTME screening score
  olevel: 10,     // max points carried by the five O'level subjects
};

export const JAMB_MAX = 400;
export const POST_UTME_MAX = 40;
export const SUBJECT_COUNT = 5;

/** OAU's absolute floor. Nobody is admitted below this aggregate. */
export const AGGREGATE_FLOOR = 50;

/**
 * O'level grade values. D7 and below are not a low score — they are a
 * disqualification, since OAU requires a minimum of C6 in all five subjects.
 * They are held here as null rather than 0 so the caller has to decide what to
 * say about them instead of quietly averaging a zero in.
 */
export const OLEVEL_POINTS = {
  A1: 10, B2: 9, B3: 8, C4: 7, C5: 6, C6: 5,
  D7: null, E8: null, F9: null,
};

export const OLEVEL_GRADES = Object.keys(OLEVEL_POINTS);
export const PASSING_GRADES = OLEVEL_GRADES.filter((g) => OLEVEL_POINTS[g] !== null);

const round2 = (n) => Math.round(n * 100) / 100;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/* ------------------------------------------------------------- the parts -- */

/** UTME score out of 400 → up to 50 points. */
export function jambPoints(score) {
  const n = Number(score);
  if (!Number.isFinite(n) || n < 0 || n > JAMB_MAX) return null;
  return round2(n / (JAMB_MAX / WEIGHTS.jamb));   // ÷ 8
}

/** Post-UTME score, already out of 40, carried across unchanged. */
export function postUtmePoints(score) {
  if (score === null || score === undefined || score === '') return null;
  const n = Number(score);
  if (!Number.isFinite(n) || n < 0 || n > POST_UTME_MAX) return null;
  return round2(n);
}

/**
 * Five O'level grades → up to 10 points.
 *
 * @param {string[]} grades exactly five grades, in slot order
 * @returns {{points: number|null, sum: number, failing: number[], filled: number}}
 *          `failing` holds the slot indexes graded below C6, so the caller can
 *          mark the offending row rather than printing a vague warning.
 */
export function olevelPoints(grades = []) {
  const failing = [];
  let sum = 0;
  let filled = 0;

  grades.forEach((g, i) => {
    const key = String(g ?? '').toUpperCase();
    if (!(key in OLEVEL_POINTS)) return;
    filled += 1;
    if (OLEVEL_POINTS[key] === null) failing.push(i);
    else sum += OLEVEL_POINTS[key];
  });

  const complete = filled === SUBJECT_COUNT && failing.length === 0;
  return {
    points: complete ? round2(sum / SUBJECT_COUNT) : null,
    sum,
    failing,
    filled,
  };
}

/* -------------------------------------------------------------- the whole -- */

/**
 * @param {{jamb: number|string, postUtme: number|string|null, grades: string[]}} input
 * @returns {{
 *   ok: boolean,
 *   jamb: number|null, postUtme: number|null, olevel: number|null,
 *   secured: number|null,      // what is already banked, out of 60
 *   aggregate: number|null,    // the full figure, null until Post-UTME exists
 *   ceiling: number|null,      // best still reachable with a perfect Post-UTME
 *   failing: number[], problems: string[]
 * }}
 */
export function computeAggregate({ jamb, postUtme = null, grades = [] }) {
  const j = jambPoints(jamb);
  const o = olevelPoints(grades);
  const p = postUtmePoints(postUtme);

  const problems = [];
  if (j === null) problems.push(`Enter a UTME score between 0 and ${JAMB_MAX}.`);
  if (o.failing.length) {
    problems.push('A grade below C6 does not meet OAU’s minimum — those subjects '
                + 'cannot be counted.');
  } else if (o.filled < SUBJECT_COUNT) {
    problems.push(`Choose all ${SUBJECT_COUNT} O’level subjects and grades.`);
  }
  if (postUtme !== null && postUtme !== '' && p === null) {
    problems.push(`Post-UTME is scored out of ${POST_UTME_MAX}.`);
  }

  const ok = j !== null && o.points !== null;
  const secured = ok ? round2(j + o.points) : null;

  return {
    ok,
    jamb: j,
    postUtme: p,
    olevel: o.points,
    secured,
    aggregate: ok && p !== null ? round2(secured + p) : null,
    ceiling: ok ? round2(secured + WEIGHTS.postUtme) : null,
    failing: o.failing,
    problems,
  };
}

/* ------------------------------------------------------------- inversion -- */

/**
 * How many Post-UTME marks are still needed to reach `target`.
 *
 * @returns {{needed: number, status: 'already'|'reachable'|'impossible'}}
 *   already      the target is met on UTME and O'level alone
 *   reachable    `needed` marks out of 40 will do it
 *   impossible   even a perfect 40 falls short
 */
export function postUtmeNeededFor(secured, target) {
  if (secured === null || !Number.isFinite(target)) {
    return { needed: NaN, status: 'impossible' };
  }

  const gap = round2(target - secured);
  if (gap <= 0) return { needed: 0, status: 'already' };
  if (gap > WEIGHTS.postUtme) return { needed: gap, status: 'impossible' };

  // Ceil to a whole mark: needing 26.4 means you must actually score 27.
  return { needed: Math.ceil(gap), status: 'reachable' };
}

/**
 * The aggregate for a hypothetical Post-UTME score — what the slider reads out.
 */
export function aggregateWith(secured, postUtmeScore) {
  if (secured === null) return null;
  return round2(secured + clamp(Number(postUtmeScore) || 0, 0, POST_UTME_MAX));
}
