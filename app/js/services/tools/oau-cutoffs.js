/**
 * Cut-off lookup, and the chance estimate built on it.
 *
 * The table is fetched once and kept in module scope. It is not fetched at boot
 * — the aggregate calculator is one screen of two apps, and 37 KB of admission
 * history has no business loading for somebody who came to scroll the feed. The
 * form renders immediately and only the RESULT waits on this.
 *
 * The chance figure is computed here, deterministically, and never by a model.
 * A language model asked to turn a cut-off table into a percentage will produce
 * a confident number with nothing behind it, and this is admission advice that
 * teenagers will act on. The model's job is to explain the number this file
 * produced, not to produce one.
 */

import { tracksFor, normalise, TRACK_LABEL } from '../data/oau-states.js';

const DATA_URL = new URL('../../../oau_cutoffs.json', import.meta.url);

let cache = null;
let inflight = null;

/** Fetch the table once. Concurrent callers share the one request. */
export function loadCutoffs() {
  if (cache) return Promise.resolve(cache);
  if (inflight) return inflight;

  inflight = fetch(DATA_URL)
    .then((r) => {
      if (!r.ok) throw new Error(`Cut-off data unavailable (${r.status})`);
      return r.json();
    })
    .then((json) => { cache = json; inflight = null; return json; })
    .catch((err) => { inflight = null; throw err; });

  return inflight;
}

/** Sessions newest first. */
export function sessionsOf(entry) {
  return Object.keys(entry ?? {}).sort().reverse();
}

/** "2024_2025" -> "2024/25" */
export function sessionLabel(key) {
  const [a, b] = String(key).split('_');
  return b ? `${a}/${b.slice(2)}` : String(key);
}

/**
 * The cut-off that applied to this candidate in one session.
 *
 * A candidate is considered on every track they qualify for and gets in on
 * whichever is easiest, so the figure that matters is the LOWEST applicable
 * one — not the merit figure, which is the one people quote and the one that
 * makes a catchment candidate think they have no chance.
 *
 * @returns {{value: number, track: string, label: string}|null}
 */
export function targetFor(session, state) {
  if (!session) return null;

  const canonical = normalise(state);
  const options = [];

  for (const track of tracksFor(state)) {
    if (track === 'merit') {
      if (Number.isFinite(session.merit)) {
        options.push({ value: session.merit, track, label: TRACK_LABEL.merit });
      }
      continue;
    }

    const map = session[track];
    if (!map) continue;

    // "All" means every state on that track cleared at the same figure.
    const raw = map[canonical] ?? map.All;
    if (Number.isFinite(raw)) {
      options.push({
        value: raw,
        track,
        label: `${TRACK_LABEL[track]}${canonical ? ` — ${canonical}` : ''}`,
      });
    }
  }

  if (!options.length) return null;
  return options.reduce((lo, o) => (o.value < lo.value ? o : lo));
}

/**
 * Everything the result screen needs about one course.
 *
 * @returns {{rows: Array, latest: object|null, previous: object|null,
 *            movement: number|null}|null}
 */
export function historyFor(table, faculty, course, state) {
  const entry = table?.[faculty]?.[course];
  if (!entry) return null;

  const rows = sessionsOf(entry).map((key) => {
    const session = entry[key];
    return {
      key,
      label: sessionLabel(key),
      merit: Number.isFinite(session?.merit) ? session.merit : null,
      target: targetFor(session, state),
      missing: !session,
    };
  });

  const usable = rows.filter((r) => r.target);
  const latest = usable[0] ?? null;
  const previous = usable[1] ?? null;

  return {
    rows,
    latest,
    previous,
    movement: latest && previous
      ? Math.round((latest.target.value - previous.target.value) * 100) / 100
      : null,
  };
}

/* ----------------------------------------------------------- the estimate -- */

/**
 * Chance of clearing the cut-off, from the margin above or below it.
 *
 * A logistic on the margin, whose steepness is set by how much the cut-off
 * actually moved between the two sessions on record. That second part is the
 * honest bit: a course whose cut-off jumped two points year on year cannot be
 * predicted as confidently as one that held steady, and the estimate should
 * say so by hedging towards 50% rather than by pretending to a precision the
 * data does not support.
 *
 * Deliberately never returns 0% or 100%. Admissions are decided by how many
 * people apply this year, which is not in this table and cannot be.
 *
 * @param {number|null} aggregate the candidate's full aggregate
 * @param {object} history from historyFor()
 */
export function chanceOf(aggregate, history) {
  if (aggregate === null || !history?.latest) return null;

  const target = history.latest.target.value;
  const margin = aggregate - target;

  // Volatility: how far the applicable cut-off moved last year, floored so a
  // perfectly steady course still leaves room for this year being different.
  const volatility = Math.max(1.2, Math.abs(history.movement ?? 0));

  const p = 1 / (1 + Math.exp(-margin / volatility));
  const pct = Math.round(Math.min(0.95, Math.max(0.03, p)) * 100);

  let band;
  if (margin >= 3) band = 'Strong';
  else if (margin >= 1) band = 'Likely';
  else if (margin >= -1) band = 'Borderline';
  else if (margin >= -3) band = 'Behind';
  else band = 'Well behind';

  return {
    pct,
    band,
    margin: Math.round(margin * 100) / 100,
    target,
    trackLabel: history.latest.target.label,
    sessionLabel: history.latest.label,
    volatile: volatility > 2,
  };
}
