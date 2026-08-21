-- ============================================================================
-- 0010 — view counts
--
-- Every listing shows a view count, and until now every one of them said 0
-- because nothing ever incremented the column.
--
-- THE COUNT IS SERVER-SIDE, AND THAT IS THE WHOLE POINT.
--
-- The number has to be the same for everybody. If the browser kept its own
-- tally, two students looking at the same card would see different figures and
-- the number would stop meaning anything. So the client reports *which cards
-- were seen* and the database owns the arithmetic — one row, one truth, read
-- back by everyone.
--
-- NO SIGN-IN REQUIRED. Views are counted for anonymous visitors too, which is
-- most of the traffic on a marketplace. That rules out an RLS policy keyed to
-- `auth.uid()`, so the increment is a security-definer function granted to
-- `anon` — narrow, and it can only ever add to one column.
--
-- WHY NOT AN UPDATE POLICY. Letting `anon` UPDATE `listings` at all, however
-- tightly the policy is written, means a hand-written REST call can set
-- `view_count` to any number it likes, and a `with check` cannot compare a new
-- value against the old one. A function that adds exactly one, per id, is the
-- only shape that cannot be abused into an arbitrary write.
-- ============================================================================

-- Batched on purpose. A scroll through a screen of cards is one request rather
-- than six, which matters far more on a 500 KB/s connection than the bytes do.
create or replace function public.bump_views(p_ids uuid[])
returns void
language sql
security definer
set search_path = public
as $fn$
  update public.listings
     set view_count = view_count + 1
   where id = any(p_ids)
     and status = 'available'
     -- A cap on how many ids one call may spend. Without it a single request
     -- could name every listing on the platform.
     and array_length(p_ids, 1) <= 40;
$fn$;

comment on function public.bump_views(uuid[]) is
  'Adds one view to each listing named. The only write path to view_count.';

-- Read current counts for the cards on screen, so a number that moved because
-- somebody else was scrolling shows up here too. Anonymous-readable, like the
-- listings themselves.
create or replace function public.view_counts(p_ids uuid[])
returns table (id uuid, view_count integer)
language sql
stable
security definer
set search_path = public
as $fn$
  select l.id, l.view_count
    from public.listings l
   where l.id = any(p_ids)
     and array_length(p_ids, 1) <= 100;
$fn$;

revoke all on function public.bump_views(uuid[])  from public;
revoke all on function public.view_counts(uuid[]) from public;
grant execute on function public.bump_views(uuid[])  to anon, authenticated;
grant execute on function public.view_counts(uuid[]) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Honest note on abuse, so the next person does not assume this is finished.
--
-- Right now a view is "a card appeared on somebody's screen", and a refresh
-- counts again. That is the owner's decision for launch and it is the right one
-- — a count that undercounts is worse than one that is slightly generous, and
-- per-user deduplication needs an identity we deliberately do not demand.
--
-- What it does NOT survive is somebody scripting the endpoint. The defences to
-- add when that starts happening, in order of value:
--
--   1. A per-IP rate limit at the edge (Supabase allows this on the gateway),
--      which costs nothing and stops the naive version.
--   2. A `listing_view_events` table keyed by (listing_id, visitor_hash, hour)
--      with a unique index, where visitor_hash is a salted hash of IP + user
--      agent. Deduplicates without storing anything identifying.
--   3. Only then, per-user counting for signed-in visitors.
--
-- The column is deliberately not exposed to direct writes, so all three can be
-- added later without changing how the app calls this.
-- ---------------------------------------------------------------------------
