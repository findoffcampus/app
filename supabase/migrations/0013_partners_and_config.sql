-- ============================================================================
-- 0013 — partner billboard, and server-side platform config
--
-- THE PARTNER PROBLEM
--
-- Tutorial centres in Ile-Ife are letting us pitch to their students in
-- exchange for a presence in the app. Giving each of them their own card in the
-- feed does not work: with five partners they would occupy most of the first
-- screen, and the feed stops being a marketplace. Giving one of them a card and
-- not the others is worse — it turns a favour into a grievance.
--
-- So there is ONE recurring slot. Partner videos rotate through it. Every
-- partner appears in the same place, at the same size, for the same share of
-- impressions. Nobody is buried and nobody is favoured, and the deal is easy to
-- describe honestly: "you are in the rotation".
--
-- ROTATION IS LEAST-SHOWN-FIRST, NOT RANDOM
--
-- Random weighted selection converges on equal share eventually, but "eventually"
-- is not something you can promise a partner in a conversation, and over a
-- single evening it visibly does not hold. Picking the partner with the fewest
-- impressions so far makes equal share exact rather than statistical, which
-- means the promise can be written down and the counter can be shown to them.
--
-- `weight` divides into the count, so a partner on weight 2 is shown twice as
-- often. It exists so a paid slot is possible later without a migration; every
-- partner is weight 1 until somebody pays.
-- ============================================================================

-- -------------------------------------------------------- platform config ----

-- One row. Settings that have to change without a deploy, because the person
-- who needs to flip them will be holding a phone, not a laptop.
create table if not exists public.platform_config (
  id                     boolean primary key default true check (id),

  -- Listings skip the moderation queue when this is on. ON at launch: there is
  -- no dedicated moderator yet, and a new seller who publishes and cannot see
  -- their own listing assumes the app is broken and does not come back.
  auto_approve_listings  boolean not null default true,

  -- Feed tuning, here rather than in the client so it can be adjusted while
  -- watching real traffic.
  partner_slot_first     integer not null default 7  check (partner_slot_first between 2 and 50),
  partner_slot_every     integer not null default 12 check (partner_slot_every between 4 and 60),

  -- The exploration floor: impressions a new listing is guaranteed before
  -- ranking is allowed to have an opinion about it.
  exploration_floor      integer not null default 40 check (exploration_floor >= 0),

  -- No more than this many cards from one seller in any 20.
  seller_diversity_cap   integer not null default 2  check (seller_diversity_cap >= 1),

  updated_at             timestamptz not null default now()
);

insert into public.platform_config (id) values (true) on conflict (id) do nothing;

alter table public.platform_config enable row level security;

drop policy if exists platform_config_read on public.platform_config;
create policy platform_config_read on public.platform_config
  for select using (true);

drop policy if exists platform_config_write on public.platform_config;
create policy platform_config_write on public.platform_config
  for all
  using (public.has_role('admin'))
  with check (public.has_role('admin'));

-- ---------------------------------------------------------------- partners ----

create table if not exists public.partners (
  id               uuid primary key default gen_random_uuid(),
  name             text not null check (length(trim(name)) between 2 and 60),
  tagline          text check (length(trim(tagline)) <= 120),

  -- Same convention as listings: a provider id, never a URL, so changing video
  -- host stays a config change rather than a data migration.
  media_provider   text not null default 'bunny',
  media_id         text not null,

  -- Where the card sends someone. A WhatsApp link for most of these.
  link_url         text check (link_url ~ '^https?://'),
  link_label       text not null default 'Learn more' check (length(trim(link_label)) <= 24),

  weight           integer not null default 1 check (weight between 1 and 10),
  active           boolean not null default true,
  starts_at        timestamptz not null default now(),
  ends_at          timestamptz,

  -- Auditable, because the equal-share promise is only worth something if the
  -- partner can be shown the number.
  impression_count bigint not null default 0,
  click_count      bigint not null default 0,

  created_at       timestamptz not null default now(),
  created_by       uuid references public.profiles(id) on delete set null,

  constraint partner_window_sane check (ends_at is null or ends_at > starts_at)
);

comment on table public.partners is
  'Advertisers rotating through the single billboard slot in the feed.';

-- The rotation reads this constantly; the partial index keeps it to the few
-- rows that are actually eligible right now.
create index partners_rotation_idx
  on public.partners ((impression_count::numeric / weight))
  where active;

-- ---------------------------------------------------------------- rotation ----

-- Whoever is furthest behind on impressions, adjusted for weight.
create or replace function public.next_partners(p_count integer default 1)
returns table (
  id uuid, name text, tagline text,
  media_provider text, media_id text,
  link_url text, link_label text
)
language sql
stable
set search_path = public
as $fn$
  select p.id, p.name, p.tagline, p.media_provider, p.media_id,
         p.link_url, p.link_label
    from public.partners p
   where p.active
     and p.starts_at <= now()
     and (p.ends_at is null or p.ends_at > now())
     and p.media_id is not null
   order by (p.impression_count::numeric / greatest(p.weight, 1)) asc, p.created_at asc
   limit greatest(coalesce(p_count, 1), 1)
$fn$;

-- Counting is server-side for the same reason listing views are: the number has
-- to be one number, and it is the basis of what we tell a partner they got.
create or replace function public.bump_partner_impressions(p_ids uuid[])
returns void
language sql
security definer
set search_path = public
as $fn$
  update public.partners
     set impression_count = impression_count + 1
   where id = any(p_ids)
     and active
     and coalesce(array_length(p_ids, 1), 0) <= 20
$fn$;

create or replace function public.bump_partner_click(p_id uuid)
returns void
language sql
security definer
set search_path = public
as $fn$
  update public.partners set click_count = click_count + 1 where id = p_id
$fn$;

-- ------------------------------------------------------------------- RLS ----

alter table public.partners enable row level security;

-- Anyone may read the rotation — most of the feed's traffic is anonymous.
-- Deliberately not exposing counts through this policy is pointless (they are
-- columns on the same row), and they are not sensitive: a partner seeing that
-- another partner has a similar number is the promise working.
drop policy if exists partners_read on public.partners;
create policy partners_read on public.partners
  for select using (
    active and starts_at <= now() and (ends_at is null or ends_at > now())
  );

drop policy if exists partners_admin_all on public.partners;
create policy partners_admin_all on public.partners
  for all
  using (public.has_role('admin'))
  with check (public.has_role('admin'));

grant execute on function public.next_partners(integer)          to anon, authenticated;
grant execute on function public.bump_partner_impressions(uuid[]) to anon, authenticated;
grant execute on function public.bump_partner_click(uuid)         to anon, authenticated;
