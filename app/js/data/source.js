/**
 * Data source.
 *
 * One interface, two implementations. The feed only ever calls `listListings`
 * and never learns whether the rows came from a fixture file or from Postgres,
 * so the UI can be built and exercised now and switched over by changing
 * CONFIG.dataSource.
 *
 * Ordering and paging are the source's job, never the browser's. The MVP sorted
 * the whole table client-side with Math.random(), which made pagination
 * impossible and meant a bumped listing could not be pinned to the top.
 */

import { CONFIG } from '../core/config.js';
import { select } from '../core/supabase.js';

/* ------------------------------------------------------------- ordering -- */

/**
 * Deterministic per-session shuffle.
 *
 * The feed should feel different each time it is opened without being random
 * *within* a session — otherwise page 2 can repeat rows from page 1. A seed is
 * fixed once per session and the same seed always produces the same order, so
 * paging stays consistent. This mirrors what the server-side ordering will do
 * once it moves into SQL.
 */
const SESSION_SEED = Math.floor(Math.random() * 2 ** 31);

function hash(id, seed) {
  let h = (id ^ seed) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

const FRESH_WINDOW_MS = 48 * 60 * 60 * 1000;

/**
 * Three bands, then a shuffle inside each.
 *
 *   0  bumped    — paid promotion
 *   1  fresh     — anything listed in the last 48 hours
 *   2  the rest
 *
 * The fresh band is the guaranteed floor of visibility every new listing gets,
 * regardless of how it performs. Without it a campus-sized marketplace starves
 * its newest sellers, they stop posting, and supply collapses — and paid Bump
 * reads as extortion rather than an upgrade. Bump sits ON TOP of that floor.
 */
function rank(listing) {
  const now = Date.now();
  const bumped = listing.bumpedUntil && new Date(listing.bumpedUntil) > now;
  const fresh = listing.createdAt && now - new Date(listing.createdAt) < FRESH_WINDOW_MS;

  const band = bumped ? 0 : fresh ? 1 : 2;
  return band * 2 ** 32 + hash(listing.id, SESSION_SEED);
}

/* ------------------------------------------------------------- fixtures -- */

async function fixtureSource() {
  const { FIXTURE_LISTINGS } = await import('./fixtures.js');
  return FIXTURE_LISTINGS;
}

/* ------------------------------------------------------------- supabase -- */

/**
 * Rows come back in the database's shape; the feed expects the app's shape.
 * Mapping here keeps every column name in one place, so a schema rename never
 * reaches a component.
 */
function fromRow(r) {
  return {
    id: r.id,
    category: r.category,
    title: r.title,
    price: r.price,
    priceUnit: r.price_unit,
    condition: r.condition ? r.condition.replace('_', '-') : null,
    area: r.area,
    seller: r.profiles?.display_name ?? 'Seller',
    description: r.description ?? null,
    specs: Array.isArray(r.specs) ? r.specs : [],
    specsReviewed: !!r.specs_reviewed,
    sellerId: r.seller_id,
    verified: r.profiles?.verified ?? false,
    tags: r.tags ?? [],
    leadCount: r.lead_count,
    likeCount: r.like_count,
    viewCount: r.view_count,
    status: r.status,
    isApproved: true,                    // RLS already filtered to live rows
    bumpedUntil: r.bumped_until ? Date.parse(r.bumped_until) : null,
    createdAt: Date.parse(r.created_at),
    cardSize: r.card_size,
    hasPoster: r.has_poster,
    media: { provider: r.media_provider, id: r.media_id },
  };
}

const LISTING_COLUMNS =
  'id,seller_id,category,title,price,price_unit,condition,area,tags,' +
  'media_provider,media_id,card_size,has_poster,' +
  'status,bumped_until,view_count,lead_count,like_count,' +
    // The FK must be named: PostgREST finds more than one path from listings to
  // profiles (seller_id directly, and again through credit_ledger) and refuses
  // to guess.
  'created_at,expires_at,description,specs,specs_reviewed,' +
  'profiles!listings_seller_id_fkey(display_name,verified)';

async function supabaseSource() {
  const rows = await select('listings', {
    select: LISTING_COLUMNS,
    filters: ['status=eq.available', `expires_at=gt.${new Date().toISOString()}`],
    order: 'created_at.desc',
    limit: 500,
  });
  return rows.map(fromRow);
}

/* --------------------------------------------------------------- public -- */

/**
 * Fetch one page of listings.
 *
 * @param {{offset?: number, limit?: number, category?: string|null}} [opts]
 * @returns {Promise<{items: object[], nextOffset: number|null}>}
 */
export async function listListings(opts = {}) {
  const offset = opts.offset ?? 0;
  const limit = opts.limit ?? CONFIG.feed.pageSize;
  const category = opts.category ?? null;

  const all = CONFIG.dataSource === 'supabase'
    ? await supabaseSource()
    : await fixtureSource();

  const visible = all
    .filter((l) => l.isApproved && l.status !== 'deleted')
    // Sold items leave the feed but survive on the seller's storefront, so the
    // browsing surface stays trustworthy without erasing a seller's history.
    .filter((l) => (opts.includeSold ? true : l.status !== 'sold'))
    .filter((l) => (category ? l.category === category : true))
    .filter((l) => (opts.sellerId ? l.sellerId === opts.sellerId : true))
    .filter((l) => (opts.maxPrice ? l.price <= opts.maxPrice : true))
    .sort((a, b) => rank(a) - rank(b));

  const items = visible.slice(offset, offset + limit);
  const nextOffset = offset + limit < visible.length ? offset + limit : null;

  return { items, nextOffset };
}


/**
 * The whole catalogue, for the on-device search index.
 *
 * Shipping every row to the browser is only sane because the catalogue is
 * campus-sized — a few thousand listings is well under a megabyte, and once it
 * is local, search costs nothing per keystroke and works offline.
 */
let cataloguePromise = null;

export function loadCatalogue() {
  if (!cataloguePromise) {
    cataloguePromise = (CONFIG.dataSource === 'supabase' ? supabaseSource() : fixtureSource())
      .then((all) => all.filter((l) => l.isApproved && l.status !== 'deleted'));
  }
  return cataloguePromise;
}

/** One seller's listings, sold ones included — this is their storefront. */
export async function listBySeller(sellerId) {
  const all = await loadCatalogue();
  return all
    .filter((l) => l.sellerId === sellerId)
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}
