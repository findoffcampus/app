/**
 * Categories.
 *
 * Sellers type their own category and the ones that catch on earn a chip in the
 * feed. Which means the client can no longer hold a hardcoded list — it asks
 * the database what the categories currently are.
 *
 * THE AUTOCOMPLETE IS THE WHOLE BALLGAME. Without it you get "electronics",
 * "Electronics", "elecronics" and "gadgets" as four separate categories inside
 * a week, the chip row fills with near-duplicates, and browsing by category
 * stops working. Steering a seller onto an existing category is worth more than
 * any amount of tidying up afterwards.
 *
 * Both lookups degrade to a built-in list rather than failing. A seller who
 * cannot reach the network still needs to be able to publish, and a feed with
 * no chips is worse than a feed with slightly stale ones.
 */

import { CONFIG } from '../core/config.js';
import { rpc } from '../core/supabase.js';

/** Last-resort list, used only when the database cannot be reached. */
const FALLBACK = [
  { slug: 'electronics', label: 'Electronics' },
  { slug: 'furniture', label: 'Furniture' },
  { slug: 'books', label: 'Books' },
  { slug: 'fashion', label: 'Fashion' },
  { slug: 'housing', label: 'Housing' },
  { slug: 'food', label: 'Food' },
  { slug: 'services', label: 'Services' },
  { slug: 'other', label: 'Other' },
];

const live = () => CONFIG.dataSource === 'supabase';

/** Mirrors `normalise_category` in SQL. Both sides must agree or slugs fork. */
export function normalise(raw) {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function labelOf(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 40);
}

/* The chip row changes slowly — it is driven by 14 days of listing volume — so
   it is cached for the session. Re-fetching it on every feed reset would be a
   request per pull-to-refresh for an answer that cannot have moved. */
let topCache = null;

export async function topCategories({ limit = 10, force = false } = {}) {
  if (topCache && !force) return topCache;
  if (!live()) { topCache = FALLBACK; return topCache; }

  try {
    const rows = await rpc('top_categories', { p_limit: limit });
    topCache = Array.isArray(rows) && rows.length ? rows : FALLBACK;
  } catch (err) {
    console.warn('top_categories failed, using fallback:', err);
    topCache = FALLBACK;
  }
  return topCache;
}

/**
 * Suggestions for the studio's category field.
 *
 * Returns existing categories first. The caller is responsible for offering
 * "create <what they typed>" when nothing matches — that choice belongs to the
 * UI, which knows whether the seller has finished typing.
 */
export async function suggestCategories(q, { limit = 8 } = {}) {
  if (!live()) {
    const needle = String(q ?? '').toLowerCase();
    return FALLBACK.filter((c) => c.label.toLowerCase().includes(needle)).slice(0, limit);
  }

  try {
    const rows = await rpc('suggest_categories', { p_q: q ?? '', p_limit: limit });
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    console.warn('suggest_categories failed:', err);
    return [];
  }
}
