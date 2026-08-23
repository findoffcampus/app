-- ============================================================================
-- 0018 — admin capability
--
-- There was no admin policy on `listings` at all. An admin could see exactly
-- what a stranger could see — live listings, plus their own — which means the
-- moderation panel could not have shown a paused, pending or expired listing
-- even though the whole point of it is to act on those.
--
-- EVERY POWER HERE IS AN RLS POLICY OR A SECURITY-DEFINER FUNCTION THAT CHECKS
-- THE ROLE ITSELF. None of it is a hidden route. A hidden route is not a
-- permission system: the anon key is public, so anyone can issue the same REST
-- call the panel issues, and the database is the only thing standing there.
--
-- Deleting a video is a queue entry, never a direct call from the browser. The
-- Bunny API key must never reach a client, admin or not — an admin's browser is
-- still a browser, and a key in it is a key on someone's laptop.
-- ============================================================================

-- ------------------------------------------------------- listings, admin ----

drop policy if exists "admins read every listing" on public.listings;
create policy "admins read every listing"
  on public.listings for select
  using (public.has_role('admin'));

drop policy if exists "admins update any listing" on public.listings;
create policy "admins update any listing"
  on public.listings for update
  using (public.has_role('admin'))
  with check (public.has_role('admin'));

drop policy if exists "admins delete any listing" on public.listings;
create policy "admins delete any listing"
  on public.listings for delete
  using (public.has_role('admin'));

-- Leads are how an admin answers "is this seller actually getting anywhere",
-- which is the question behind most moderation decisions.
drop policy if exists "admins read every lead" on public.leads;
create policy "admins read every lead"
  on public.leads for select
  using (public.has_role('admin'));

-- Granting a role. Self-assignment stays impossible: the policy requires the
-- CALLER to already be an admin, so the first one has to be made in SQL.
drop policy if exists "admins update any profile" on public.profiles;
create policy "admins update any profile"
  on public.profiles for update
  using (public.has_role('admin'))
  with check (public.has_role('admin'));

-- ---------------------------------------------------------- the listing view --

-- One call for the moderation table: the listing, who posted it, and the
-- numbers that decide what to do about it.
create or replace function public.admin_listings(
  p_status  text default null,
  p_search  text default null,
  p_limit   integer default 50,
  p_offset  integer default 0
)
returns table (
  id uuid, title text, category text, price integer, status listing_status,
  card_size card_size, media_provider text, media_id text,
  view_count integer, lead_count integer, max_leads integer, like_count integer,
  created_at timestamptz, feed_until timestamptz, expires_at timestamptz,
  sold_at timestamptz, purged_at timestamptz, bumped_until timestamptz,
  relist_count integer,
  seller_id uuid, seller_name text, seller_whatsapp text, seller_verified boolean
)
language sql
stable
security definer
set search_path = public
as $fn$
  select l.id, l.title, l.category, l.price, l.status,
         l.card_size, l.media_provider, l.media_id,
         l.view_count, l.lead_count,
         coalesce(l.max_leads, public.default_max_leads(l.card_size)),
         l.like_count,
         l.created_at, l.feed_until, l.expires_at,
         l.sold_at, l.purged_at, l.bumped_until, l.relist_count,
         p.id, p.display_name, p.whatsapp, p.verified
    from public.listings l
    join public.profiles p on p.id = l.seller_id
   where public.has_role('admin')
     and (p_status is null or l.status::text = p_status)
     and (
       p_search is null or trim(p_search) = ''
       or l.title ilike '%' || trim(p_search) || '%'
       or p.display_name ilike '%' || trim(p_search) || '%'
     )
   order by l.created_at desc
   limit greatest(coalesce(p_limit, 50), 1)
  offset greatest(coalesce(p_offset, 0), 0)
$fn$;

-- ------------------------------------------------------------- the actions --

-- Pause / restore. Pausing is a status change, not a delete: the video stays,
-- the seller keeps the listing, and it can be put back in one tap. Almost every
-- moderation decision should be this one rather than a deletion.
create or replace function public.admin_set_status(p_id uuid, p_status listing_status)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if not public.has_role('admin') then
    raise exception 'Admins only' using errcode = 'insufficient_privilege';
  end if;

  update public.listings
     set status = p_status,
         -- Restoring something that had already fallen out of the feed would
         -- otherwise put back a listing whose week had expired, and it would
         -- vanish again on the next sweep.
         feed_until = case
           when p_status = 'available' and feed_until <= now()
             then now() + interval '7 days'
           else feed_until
         end
   where id = p_id;
end;
$fn$;

-- Delete the video. Queued, not done here — Postgres cannot call Bunny, and the
-- key it would need must not exist in a browser. The worker drains the queue and
-- confirms, which is also what makes a failed delete visible instead of silent.
create or replace function public.admin_purge_media(p_id uuid, p_reason text default 'manual')
returns bigint
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_media text;
  v_queue bigint;
begin
  if not public.has_role('admin') then
    raise exception 'Admins only' using errcode = 'insufficient_privilege';
  end if;

  select media_id into v_media from public.listings where id = p_id;
  if v_media is null then
    raise exception 'Listing has no media' using errcode = 'no_data_found';
  end if;

  insert into public.media_purge_queue (listing_id, media_id, reason)
  values (p_id, v_media, p_reason)
  on conflict do nothing
  returning id into v_queue;

  update public.listings set status = 'removed' where id = p_id;
  return v_queue;
end;
$fn$;

-- Bumping from the panel, for a partner or an apology. Does not touch credits —
-- this is a gift, and running it through the wallet would invent a transaction
-- that never happened.
create or replace function public.admin_bump(p_id uuid, p_hours integer default 24)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_until timestamptz;
begin
  if not public.has_role('admin') then
    raise exception 'Admins only' using errcode = 'insufficient_privilege';
  end if;

  update public.listings
     set bumped_until = greatest(coalesce(bumped_until, now()), now())
                        + make_interval(hours => greatest(p_hours, 1))
   where id = p_id
  returning bumped_until into v_until;

  return v_until;
end;
$fn$;

create or replace function public.admin_set_max_leads(p_id uuid, p_max integer)
returns void
language sql
security definer
set search_path = public
as $fn$
  update public.listings
     set max_leads = greatest(least(p_max, 500), 1)
   where id = p_id and public.has_role('admin')
$fn$;

-- ---------------------------------------------------------------- cashouts --

-- The redemption queue, with the two numbers needed to judge it: what they are
-- asking for, and what they have.
create or replace function public.admin_redemptions(p_status text default null)
returns table (
  id uuid, user_id uuid, display_name text, whatsapp text,
  coins integer, naira_value integer, destination text,
  status redemption_status, note text,
  created_at timestamptz, settled_at timestamptz,
  balance integer, streak integer
)
language sql
stable
security definer
set search_path = public
as $fn$
  select r.id, r.user_id, p.display_name, p.whatsapp,
         r.coins, r.naira_value, r.destination,
         r.status, r.note, r.created_at, r.settled_at,
         coalesce(w.balance, 0), coalesce(s.current_days, 0)
    from public.coin_redemptions r
    join public.profiles p on p.id = r.user_id
    left join public.coin_wallets w on w.user_id = r.user_id
    left join public.streaks s on s.user_id = r.user_id
   where public.has_role('admin')
     and (p_status is null or r.status::text = p_status)
   order by
     case r.status when 'requested' then 0 when 'approved' then 1 else 2 end,
     r.created_at asc
$fn$;

-- ------------------------------------------------------------------ stats --

create or replace function public.admin_overview()
returns jsonb
language sql
stable
security definer
set search_path = public
as $fn$
  select case when not public.has_role('admin') then '{}'::jsonb else jsonb_build_object(
    'live',           (select count(*) from public.listings
                        where status = 'available' and feed_until > now()),
    'pending',        (select count(*) from public.listings where status = 'pending'),
    'expiring',       (select count(*) from public.listings
                        where status = 'available' and feed_until > now()
                          and feed_until < now() + interval '2 days'),
    'awaiting_purge', (select count(*) from public.media_purge_queue where purged_at is null),
    'open_cashouts',  (select count(*) from public.coin_redemptions
                        where status in ('requested', 'approved')),
    'sellers',        (select count(distinct seller_id) from public.listings),
    'leads_7d',       (select count(*) from public.leads
                        where created_at > now() - interval '7 days'),
    'partners',       (select count(*) from public.partners where active)
  ) end
$fn$;

grant execute on function public.admin_listings(text, text, integer, integer) to authenticated;
grant execute on function public.admin_set_status(uuid, listing_status)        to authenticated;
grant execute on function public.admin_purge_media(uuid, text)                 to authenticated;
grant execute on function public.admin_bump(uuid, integer)                     to authenticated;
grant execute on function public.admin_set_max_leads(uuid, integer)            to authenticated;
grant execute on function public.admin_redemptions(text)                       to authenticated;
grant execute on function public.admin_overview()                              to authenticated;
