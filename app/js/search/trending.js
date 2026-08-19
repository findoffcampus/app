/**
 * Trending filters.
 *
 * Pill order is earned, not hardcoded: whatever people actually search and tap
 * rises to the front. On a campus the popular categories shift by season —
 * mattresses and fridges in the first weeks, textbooks at exams — and a fixed
 * order would be wrong most of the year.
 *
 * Counts are local for now. When Supabase lands this becomes an aggregate query
 * over real search events and the interface stays the same, so the UI does not
 * change. Local counts still matter after that: they personalise the order to
 * one user on top of the global trend.
 *
 * One pill can be PINNED. It always sorts first and survives restarts — for the
 * student who only ever wants one thing and should not have to hunt for it.
 */

const KEY = 'foc.trending.v1';
const PIN_KEY = 'foc.pinned.v1';
const DECAY_DAYS = 21;

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ranking is a nicety; never let storage break the feed */
  }
}

/** { [value]: { n: count, t: last used ms } } */
let counts = read(KEY, {});
let pinned = read(PIN_KEY, null);

/**
 * Recency-weighted score. A category searched twenty times last term should not
 * outrank one searched five times this week, so weight decays over three weeks.
 */
function scoreOf(entry) {
  if (!entry) return 0;
  const ageDays = (Date.now() - (entry.t ?? 0)) / 86400000;
  const decay = Math.max(0.15, 1 - ageDays / DECAY_DAYS);
  return entry.n * decay;
}

export function record(value) {
  if (!value) return;
  const key = String(value).toLowerCase();
  const prev = counts[key] ?? { n: 0, t: 0 };
  counts[key] = { n: prev.n + 1, t: Date.now() };
  write(KEY, counts);
}

export const pinnedFilter = () => pinned;

export function togglePin(value) {
  pinned = pinned === value ? null : value;
  write(PIN_KEY, pinned);
  return pinned;
}

/**
 * Order the filter pills.
 *
 * @param {{id: string|null, label: string}[]} filters
 * @param {Record<string, number>} [supply] listing count per category — the
 *        cold-start signal, so day one is not alphabetical noise
 */
export function rankFilters(filters, supply = {}) {
  const [all, ...rest] = filters;      // "All" is always first, never ranked

  const scored = rest.map((f) => ({
    ...f,
    // Usage dominates; supply only breaks ties and seeds an empty history.
    score: scoreOf(counts[String(f.id).toLowerCase()]) * 100 + (supply[f.id] ?? 0),
  }));

  scored.sort((a, b) => {
    if (a.id === pinned) return -1;
    if (b.id === pinned) return 1;
    return b.score - a.score;
  });

  return [all, ...scored];
}

/** Search terms people actually used, most recent first — for suggestions. */
export function recentTerms(limit = 5) {
  return Object.entries(counts)
    .filter(([k]) => k.includes(' ') || k.length > 2)
    .sort((a, b) => (b[1].t ?? 0) - (a[1].t ?? 0))
    .slice(0, limit)
    .map(([term]) => term);
}
