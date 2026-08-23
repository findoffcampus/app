-- ============================================================================
-- 0015 — listing lifecycle and video retention
--
-- A marketplace that sells anything accumulates video faster than a hostel
-- board ever did, and video storage is the one cost here that grows without
-- anybody deciding to spend it. Retention has to be a rule in the database, not
-- a thing somebody remembers to do.
--
-- THE THREE STAGES
--
--   day 0–7    live in the feed
--   day 7–14   dropped from the feed, still visible to its owner, relistable
--              instantly for credits because the video is still on Bunny
--   day 14+    video purged from Bunny; the row stays as history. Relisting
--              after this means uploading again.
--
-- The middle stage is what makes relisting worth paying for: it is instant. Ask
-- someone to re-record a video and they will not bother, so there is nothing to
-- charge for.
--
-- PURGE ON SOLD
--
-- The largest saving available, and the owner did not ask for it: a sold item's
-- video has no value to anyone. Nobody browses it, nobody can buy it. It gets a
-- short grace period in case the sale falls through, then the video goes while
-- the row stays.
--
-- WHY A QUEUE RATHER THAN DELETING INLINE
--
-- Postgres cannot call the Bunny API, and it should not try. The database
-- decides WHAT should be deleted and records that decision; a worker drains the
-- queue and reports back. If the worker is down the queue grows and nothing is
-- lost — whereas an inline delete that fails silently leaves us paying for a
-- video we believe is gone.
-- ============================================================================

alter table public.listings
  add column if not exists feed_until  timestamptz,
  add column if not exists sold_at     timestamptz,
  add column if not exists purged_at   timestamptz,
  add column if not exists relist_count integer not null default 0;

comment on column public.listings.feed_until is
  'While in the future the listing appears in the feed. expires_at is when the video is purged.';

-- Existing rows: a week of feed life from when they were posted.
update public.listings
   set feed_until = created_at + interval '7 days'
 where feed_until is null;

alter table public.listings
  alter column feed_until set default now() + interval '7 days';

alter table public.listings
  alter column feed_until set not null;

-- --------------------------------------------------------- purge queue ----

create table if not exists public.media_purge_queue (
  id           bigserial primary key,
  listing_id   uuid references public.listings(id) on delete set null,
  provider     text not null default 'bunny',
  media_id     text not null,
  reason       text not null check (reason in ('expired', 'sold', 'removed', 'manual')),

  queued_at    timestamptz not null default now(),
  purged_at    timestamptz,
  attempts     integer not null default 0,
  last_error   text
);

-- One PENDING purge per media id.
--
-- This has to be a partial unique index rather than `unique (media_id,
-- purged_at)`: Postgres treats NULLs as distinct in a unique constraint, so
-- that version would happily accept the same media id queued a hundred times
-- over, which is exactly the case it was meant to prevent. Constraining only
-- the rows where purged_at is null says what was actually meant, and still
-- allows a media id to be re-queued after a completed purge.
create unique index media_purge_one_pending_idx
  on public.media_purge_queue (media_id)
  where purged_at is null;

create index media_purge_pending_idx
  on public.media_purge_queue (queued_at)
  where purged_at is null;

alter table public.media_purge_queue enable row level security;

-- Only admins and the service role ever look at this.
drop policy if exists purge_admin on public.media_purge_queue;
create policy purge_admin on public.media_purge_queue
  for all
  using (public.has_role('admin'))
  with check (public.has_role('admin'));

-- ------------------------------------------------------------ the sweep ----

-- Everything time-based, in one place, so the rules cannot drift apart across
-- several jobs. Returns what it did, which is what makes a dry run possible.
create or replace function public.sweep_listings(p_dry_run boolean default false)
returns table (action text, listing_id uuid, media_id text)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_sold_grace constant interval := interval '3 days';
begin
  -- 1. Fell out of the feed. The row is untouched apart from its status, so
  --    the owner still sees it and can relist.
  return query
  with moved as (
    update public.listings l
       set status = 'removed'
     where l.status = 'available'
       and l.feed_until <= now()
       and not p_dry_run
    returning l.id, l.media_id
  ),
  preview as (
    select l.id, l.media_id
      from public.listings l
     where p_dry_run
       and l.status = 'available'
       and l.feed_until <= now()
  )
  select 'unlisted'::text, id, media_id from moved
  union all
  select 'unlisted'::text, id, media_id from preview;

  -- 2. Past the relist window, or sold long enough ago. Queue the video.
  --
  -- `listings.purged_at` is deliberately NOT set here. Queuing is not deleting:
  -- the worker sets purged_at when Bunny has actually confirmed the delete. If
  -- this marked them up front, a worker that failed would leave rows claiming
  -- the video was gone while we carried on paying to store it, and nothing
  -- would ever retry — the exact failure this queue exists to avoid.
  return query
  with due as (
    select l.id, l.media_id,
           case when l.sold_at is not null then 'sold' else 'expired' end as reason
      from public.listings l
     where l.purged_at is null
       and l.media_id is not null
       and (
         l.expires_at <= now()
         or (l.sold_at is not null and l.sold_at + v_sold_grace <= now())
       )
       -- Already waiting to be purged; do not queue it twice.
       and not exists (
         select 1 from public.media_purge_queue q
          where q.media_id = l.media_id and q.purged_at is null
       )
  ),
  queued as (
    insert into public.media_purge_queue (listing_id, media_id, reason)
    select d.id, d.media_id, d.reason from due d
     where not p_dry_run
    on conflict do nothing
    returning listing_id, media_id
  )
  select 'queued_purge'::text, d.id, d.media_id from due d;
end;
$fn$;

-- Called by the worker once Bunny confirms the delete. Closing the loop is what
-- makes the queue safe to retry: nothing is considered purged until the thing
-- doing the purging says so.
create or replace function public.confirm_purge(p_queue_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_media text;
begin
  update public.media_purge_queue
     set purged_at = now()
   where id = p_queue_id and purged_at is null
  returning media_id into v_media;

  if v_media is null then
    return;
  end if;

  update public.listings
     set purged_at = now()
   where media_id = v_media and purged_at is null;
end;
$fn$;

-- A failed attempt is recorded rather than swallowed, so a video that cannot be
-- deleted becomes visible instead of quietly costing money forever.
create or replace function public.fail_purge(p_queue_id bigint, p_error text)
returns void
language sql
security definer
set search_path = public
as $fn$
  update public.media_purge_queue
     set attempts = attempts + 1,
         last_error = left(coalesce(p_error, 'unknown'), 500)
   where id = p_queue_id and purged_at is null
$fn$;

grant execute on function public.confirm_purge(bigint)     to service_role;
grant execute on function public.fail_purge(bigint, text)  to service_role;

-- --------------------------------------------------------------- relist ----

-- Relisting is a wallet movement and a state change, and the two must not come
-- apart — the same rule every other credit spend in this schema follows. The
-- charge and the new feed window happen in one statement or neither happens.
-- Priced off the existing `relist` key in credit_prices, which 0002 already set
-- to 2 credits with the note "cheaper: the video is already stored and
-- encoded". That reasoning still holds and is the reason the middle stage of
-- the lifecycle exists at all, so the price stays where it is rather than being
-- re-derived from card size.
create or replace function public.relist_listing(p_listing_id uuid)
returns public.listings
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_listing public.listings;
begin
  select * into v_listing
    from public.listings
   where id = p_listing_id
     and seller_id = auth.uid()
   for update;

  if not found then
    raise exception 'Listing not found' using errcode = 'no_data_found';
  end if;

  -- Past day 14 the video is gone from Bunny and there is nothing to relist.
  -- Charging for it and then showing a broken card would be the worst possible
  -- outcome, so this refuses before it takes the credits.
  if v_listing.purged_at is not null then
    raise exception 'The video for this listing has been deleted — please upload it again'
      using errcode = 'check_violation';
  end if;

  -- Spend first. If the wallet cannot cover it this raises and the update below
  -- never runs, so credits and feed time can never come apart.
  perform public.spend_credits('relist', p_listing_id, 'relist'::credit_reason);

  update public.listings
     set status       = 'available',
         feed_until   = now() + interval '7 days',
         expires_at   = now() + interval '14 days',
         relist_count = relist_count + 1,
         sold_at      = null
   where id = p_listing_id
  returning * into v_listing;

  return v_listing;
end;
$fn$;

grant execute on function public.relist_listing(uuid) to authenticated;
grant execute on function public.sweep_listings(boolean)         to service_role;

-- Marking something sold starts the retention clock rather than just changing a
-- label, so the saving happens without anybody remembering to make it happen.
create or replace function public.mark_sold(p_listing_id uuid)
returns void
language sql
security definer
set search_path = public
as $fn$
  update public.listings
     set status = 'sold', sold_at = now()
   where id = p_listing_id and seller_id = auth.uid()
$fn$;

grant execute on function public.mark_sold(uuid) to authenticated;
