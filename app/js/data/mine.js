/**
 * The signed-in user's own listings and saved items.
 *
 * Separate from `source.js` because the feed loader deliberately fetches only
 * live rows, and this is the one place that must see everything a seller has:
 * paused, expired, sold, and past the point where the video was deleted. RLS
 * already permits exactly that through "sellers read their own listings", so
 * the query is safe and does not need any privileged path.
 */

import { CONFIG } from '../core/config.js';
import { select } from '../core/supabase.js';
import { currentUser } from '../core/supabase.js';

const COLUMNS =
  'id,title,category,price,price_unit,condition,status,card_size,'
  + 'media_provider,media_id,has_poster,'
  + 'view_count,lead_count,like_count,max_leads,'
  + 'created_at,feed_until,expires_at,sold_at,purged_at,bumped_until,relist_count';

const DAY = 86_400_000;

/**
 * Work out what this listing's situation actually is, once, here — so every
 * screen showing it says the same thing.
 *
 * The states a seller cares about are not the same as the `status` column:
 * "live", "about to drop out", "can be relisted cheaply", and "the video is
 * gone" are the four that change what they should do next.
 */
export function lifecycleOf(row) {
  const now = Date.now();
  const feedUntil = row.feed_until ? Date.parse(row.feed_until) : null;
  const expires = row.expires_at ? Date.parse(row.expires_at) : null;

  if (row.status === 'sold') {
    return { state: 'sold', label: 'Sold', canRelist: false };
  }
  if (row.purged_at) {
    return {
      state: 'gone',
      label: 'Video deleted',
      hint: 'Past two weeks the video is removed to keep storage down. Post it again to relist.',
      canRelist: false,
    };
  }
  if (row.status === 'pending') {
    return { state: 'pending', label: 'Awaiting review', canRelist: false };
  }
  if (row.status === 'available' && feedUntil && feedUntil > now) {
    const daysLeft = Math.ceil((feedUntil - now) / DAY);
    return {
      state: 'live',
      label: daysLeft <= 1 ? 'Last day in the feed' : `${daysLeft} days left`,
      daysLeft,
      urgent: daysLeft <= 2,
      canRelist: false,
    };
  }
  if (expires && expires > now) {
    const graceLeft = Math.ceil((expires - now) / DAY);
    return {
      state: 'expired',
      label: 'Out of the feed',
      hint: `Relist within ${graceLeft} day${graceLeft === 1 ? '' : 's'} and it goes back up straight away.`,
      graceLeft,
      canRelist: true,
    };
  }
  return {
    state: 'gone',
    label: 'Expired',
    hint: 'The video has been removed. Post it again to relist.',
    canRelist: false,
  };
}

/** Everything the signed-in seller has ever posted, newest first. */
export async function myListings() {
  const user = currentUser();
  if (!user || CONFIG.dataSource !== 'supabase') return [];

  return select('listings', {
    select: COLUMNS,
    filters: [`seller_id=eq.${user.id}`],
    order: 'created_at.desc',
    limit: 200,
  });
}

/**
 * The listings this user has saved.
 *
 * Read through the join table rather than from the local saved-id cache: the
 * cache is per device, and somebody who saved a mattress on their phone should
 * still see it after signing in on a laptop.
 */
export async function mySaved() {
  const user = currentUser();
  if (!user || CONFIG.dataSource !== 'supabase') return [];

  const rows = await select('saved_listings', {
    select: `listing_id,created_at,listings!inner(${COLUMNS},`
          + 'profiles!listings_seller_id_fkey(display_name,verified))',
    filters: [`user_id=eq.${user.id}`],
    order: 'created_at.desc',
    limit: 200,
  });

  // A saved listing whose owner deleted it comes back with a null join; drop
  // those rather than rendering an empty card.
  return rows.map((r) => r.listings).filter(Boolean);
}

/** Totals for the profile header. Derived from the rows already fetched. */
export function totalsOf(rows) {
  return rows.reduce((acc, r) => ({
    listings: acc.listings + 1,
    live: acc.live + (lifecycleOf(r).state === 'live' ? 1 : 0),
    views: acc.views + (r.view_count ?? 0),
    leads: acc.leads + (r.lead_count ?? 0),
  }), { listings: 0, live: 0, views: 0, leads: 0 });
}
