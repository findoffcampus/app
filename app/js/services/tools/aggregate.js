/**
 * Post-UTME aggregate calculator.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * IMPORTANT — the weighting below MUST be confirmed against the current OAU
 * admission brochure before this is shown to aspirants as authoritative.
 *
 * Universities revise the split between JAMB, O'level and Post-UTME most years,
 * and publishing a stale formula to people making course choices would be worse
 * than publishing nothing. The weights are isolated in WEIGHTS so a correction
 * is a one-line change, and the UI shows the breakdown so the basis is visible
 * rather than hidden behind a single number.
 * ─────────────────────────────────────────────────────────────────────────────
 */

export const WEIGHTS = {
  jamb: 50,     // % of the aggregate carried by the JAMB/UTME score
  olevel: 50,   // % carried by O'level grades
};

export const JAMB_MAX = 400;

/** O'level grade values, best five relevant subjects. */
export const OLEVEL_POINTS = {
  A1: 10, B2: 9, B3: 8, C4: 7, C5: 6, C6: 5,
  D7: 0, E8: 0, F9: 0,
};

export const OLEVEL_GRADES = Object.keys(OLEVEL_POINTS);

const SUBJECT_COUNT = 5;
const OLEVEL_MAX = OLEVEL_POINTS.A1 * SUBJECT_COUNT;   // 50

/**
 * @param {{jambScore: number, olevelGrades: string[]}} input
 *        olevelGrades: up to five grades, e.g. ['A1','B2','B3','C4','C5']
 * @returns {{aggregate: number, jambPart: number, olevelPart: number,
 *            usedGrades: string[], warning: string|null}|null}
 */
export function computeAggregate({ jambScore, olevelGrades = [] }) {
  const jamb = Number(jambScore);

  if (!Number.isFinite(jamb) || jamb < 0 || jamb > JAMB_MAX) return null;

  // Best five count; anything beyond that is ignored rather than penalised.
  const ranked = olevelGrades
    .map((g) => String(g).toUpperCase())
    .filter((g) => g in OLEVEL_POINTS)
    .sort((a, b) => OLEVEL_POINTS[b] - OLEVEL_POINTS[a]);

  const used = ranked.slice(0, SUBJECT_COUNT);
  const olevelRaw = used.reduce((sum, g) => sum + OLEVEL_POINTS[g], 0);

  const jambPart = (jamb / JAMB_MAX) * WEIGHTS.jamb;
  const olevelPart = (olevelRaw / OLEVEL_MAX) * WEIGHTS.olevel;

  let warning = null;
  if (used.length < SUBJECT_COUNT) {
    warning = `Only ${used.length} of ${SUBJECT_COUNT} subjects entered — `
            + 'your real aggregate will be higher once the rest are added.';
  }
  if (used.some((g) => OLEVEL_POINTS[g] === 0)) {
    warning = 'A grade below C6 usually does not count towards admission.';
  }

  return {
    aggregate: Math.round((jambPart + olevelPart) * 100) / 100,
    jambPart: Math.round(jambPart * 100) / 100,
    olevelPart: Math.round(olevelPart * 100) / 100,
    usedGrades: used,
    warning,
  };
}
