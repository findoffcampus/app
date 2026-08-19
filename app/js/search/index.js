/**
 * Search index — built and queried entirely on the device.
 *
 * The whole catalogue is small enough to ship to the browser. A few thousand
 * listings of searchable text is well under a megabyte, and once it is here:
 *
 *   · results update on every keystroke with no debounce, no spinner, no request
 *   · search works with no connection at all
 *   · typo tolerance is affordable, because nothing is paid per query
 *
 * That is the whole optimisation. Most products cannot do this because their
 * catalogue is too big; at campus scale it is the largest speed win available,
 * and speed is the retention mechanic here — people come back because finding
 * things is fast, not because the videos are entertaining.
 */

/* ---------------------------------------------------------------- terms -- */

/**
 * How students actually type. A search that only matches the formal word is a
 * search that fails on a phone keyboard in a hurry.
 */
const SYNONYMS = {
  matress: 'mattress', matres: 'mattress', bed: 'mattress',
  gen: 'generator', genny: 'generator',
  fridge: 'refrigerator', freezer: 'refrigerator',
  lappy: 'laptop', pc: 'laptop', system: 'laptop',
  fone: 'phone', mobile: 'phone', android: 'phone',
  rechargeable: 'fan', standing: 'fan',
  cooker: 'stove', gas: 'stove',
  book: 'textbook', books: 'textbook', handout: 'textbook',
  sofa: 'chair', settee: 'chair',
  selfcon: 'self contain', 'self-con': 'self contain',
  roomate: 'roommate', roomie: 'roommate',
  cheap: '', affordable: '', good: '',      // stop-words: every seller says these
};

const STOP = new Set(['a', 'an', 'the', 'for', 'of', 'in', 'at', 'to', 'and', 'or', 'is']);

function normalise(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Turn raw query words into TERMS, where each term carries its alternatives.
 *
 * This has to be a set of alternatives, not extra words. Expanding "fridge"
 * into ["refrigerator", "fridge"] as two required terms means the row must
 * contain both, and no listing ever says both — so the synonym silently made
 * the search worse rather than better.
 */
function buildQuery(text) {
  const terms = [];

  for (const word of normalise(text)) {
    if (STOP.has(word)) continue;

    const mapped = SYNONYMS[word];
    if (mapped === '') continue;                    // noise word, dropped

    const alts = mapped ? [mapped, word] : [word];
    terms.push(alts);
  }

  return terms;
}

/** Document side: plain tokens, no synonym expansion. */
function docTokens(text) {
  return normalise(text).filter((t) => !STOP.has(t));
}

/* ------------------------------------------------------------ distance -- */

/**
 * Damerau-style edit distance, capped at `max`. Bails out early — we only ever
 * care whether two short words are within one or two edits, never the exact
 * distance between long ones.
 */
function withinEdits(a, b, max) {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return Infinity;

  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    let best = i;

    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(row[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
      if (row[j] < best) best = row[j];
    }

    if (best > max) return Infinity;          // no path back under the cap
    prev = row;
  }

  return prev[b.length] <= max ? prev[b.length] : Infinity;
}

/* --------------------------------------------------------------- build -- */

/**
 * @param {object[]} listings
 * @returns {{records: object[]}} an index ready to query
 */
export function buildIndex(listings) {
  const records = listings.map((l) => {
    const fields = [l.title, l.category, l.condition, l.area, l.seller, ...(l.tags ?? [])];
    const tokens = docTokens(fields.join(' '));

    return {
      listing: l,
      tokens: [...new Set(tokens)],
      // Kept whole so a phrase like "self contain" can match as typed.
      haystack: normalise(fields.join(' ')).join(' '),
    };
  });

  return { records };
}

/* --------------------------------------------------------------- query -- */

/**
 * Score one record against the query tokens.
 *
 * Weighting favours certainty: an exact token match beats a prefix, which beats
 * a near-miss. Every query token must match something, so "cheap fridge lagos"
 * does not return every fridge.
 */
function scoreAlt(record, alt) {
  // A multi-word alternative ("self contain") is a phrase, matched whole.
  if (alt.includes(' ')) return record.haystack.includes(alt) ? 40 : 0;

  let best = 0;

  for (const t of record.tokens) {
    if (t === alt) return 40;
    if (t.startsWith(alt)) { best = Math.max(best, 28); continue; }
    if (alt.length >= 4 && t.includes(alt)) { best = Math.max(best, 18); continue; }

    // Typo tolerance scales with word length — one edit for short words, two
    // for longer, so "refrigirator" still finds "refrigerator".
    if (alt.length >= 4) {
      const cap = alt.length >= 7 ? 2 : 1;
      if (withinEdits(alt, t, cap) !== Infinity) best = Math.max(best, 12);
    }
  }

  return best;
}

/**
 * Score a record against the query.
 *
 * Every TERM must match something, so "cheap fridge laptop" does not return
 * every fridge. But a term is satisfied by ANY of its alternatives, which is
 * what makes slang work without narrowing the result.
 */
function score(record, terms, raw) {
  let total = 0;

  if (raw.length >= 3 && record.haystack.includes(raw)) total += 60;   // phrase hit

  for (const alts of terms) {
    let best = 0;
    for (const alt of alts) best = Math.max(best, scoreAlt(record, alt));
    if (best === 0) return 0;                 // an unsatisfied term kills the row
    total += best;
  }

  return total;
}

/**
 * @param {{records: object[]}} index
 * @param {string} text
 * @param {{limit?: number, filter?: (l) => boolean}} [opts]
 * @returns {object[]} matching listings, best first
 */
export function search(index, text, { limit = 60, filter } = {}) {
  const raw = normalise(text).join(' ');
  const terms = buildQuery(text);
  if (!terms.length) return [];

  const hits = [];

  for (const record of index.records) {
    if (filter && !filter(record.listing)) continue;
    const s = score(record, terms, raw);
    if (s > 0) hits.push({ s, listing: record.listing });
  }

  hits.sort((a, b) => b.s - a.s);
  return hits.slice(0, limit).map((h) => h.listing);
}

/**
 * Suggestions for an empty or partial box — the tokens that actually exist in
 * the catalogue, so we never suggest a search that returns nothing.
 */
export function suggest(index, text, limit = 6) {
  const q = normalise(text).join('');
  const counts = new Map();

  for (const record of index.records) {
    for (const t of record.tokens) {
      if (t.length < 3) continue;
      if (q && !t.startsWith(q)) continue;
      counts.set(t, (counts.get(t) ?? 0) + 1);
    }
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([term, count]) => ({ term, count }));
}
