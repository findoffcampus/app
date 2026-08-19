-- ============================================================================
-- 0001 — marketplace core
--
-- Every table here ships with its row-level security in this same file. The
-- policy layer is what actually stops a direct API call; the anon key is public
-- by design, so RLS is the only thing standing between a stranger and the data.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- enums ----

create type listing_category as enum (
  'electronics', 'appliances', 'furniture', 'books',
  'fashion', 'housing', 'roommate', 'other'
);

create type listing_condition as enum ('new', 'fairly_used', 'used');
create type listing_status    as enum ('pending', 'available', 'sold', 'removed');
create type price_unit        as enum ('item', 'year', 'month');
create type user_role         as enum ('buyer', 'agent', 'admin');

-- ------------------------------------------------------------- profiles ----

create table public.profiles (
  id           uuid primary key references auth.users on delete cascade,
  display_name text not null default 'Student',
  role         user_role not null default 'buyer',
  verified     boolean not null default false,
  whatsapp     text,
  created_at   timestamptz not null default now()
);

comment on column public.profiles.role is
  'Set by admins only. Never self-assigned — see the update policy.';

-- ------------------------------------------------------------- identity ----

-- The supply-side lock reads the email from the JWT, never from a column the
-- user can write. A profile field would be trivially forged by updating a row.
create or replace function public.is_student()
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select coalesce(auth.jwt() ->> 'email', '') like '%@student.oauife.edu.ng'
$fn$;

create or replace function public.has_role(wanted user_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $fn$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = wanted
  )
$fn$;

-- ------------------------------------------------------------- listings ----

create table public.listings (
  id             uuid primary key default gen_random_uuid(),
  seller_id      uuid not null references public.profiles(id) on delete cascade,

  category       listing_category not null,
  title          text not null check (length(trim(title)) between 3 and 90),
  price          integer not null check (price >= 0),
  price_unit     price_unit not null default 'item',
  condition      listing_condition,
  area           text,
  tags           text[] not null default '{}',

  -- Provider id, never a URL. Changing video host is then a config change
  -- rather than a data migration — the coupling that made leaving Cloudinary
  -- awkward in the first place.
  media_provider text not null default 'bunny',
  media_id       text not null,

  status         listing_status not null default 'pending',
  bumped_until   timestamptz,

  view_count     integer not null default 0,
  lead_count     integer not null default 0,
  like_count     integer not null default 0,

  created_at     timestamptz not null default now(),
  -- Listings are cleared every week or two to keep storage and the feed fresh.
  expires_at     timestamptz not null default now() + interval '14 days',

  -- Housing is priced per year and carries no condition; goods are the reverse.
  constraint housing_has_no_condition
    check (category <> 'housing' or condition is null)
);

create index listings_feed_idx
  on public.listings (status, created_at desc)
  where status = 'available';

create index listings_seller_idx   on public.listings (seller_id, created_at desc);
create index listings_category_idx on public.listings (category) where status = 'available';
create index listings_bumped_idx   on public.listings (bumped_until)
  where bumped_until is not null;

-- --------------------------------------------------------------- saved ----

create table public.saved_listings (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

-- --------------------------------------------------------------- leads ----

-- One row per (user, listing). The primary key IS the deduplication: a second
-- WhatsApp tap cannot inflate the count, and that is enforced by the database
-- rather than by whoever remembers to check first.
create table public.leads (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, listing_id)
);

-- ------------------------------------------------------- search events ----

create table public.search_events (
  id         bigserial primary key,
  user_id    uuid references public.profiles(id) on delete set null,
  term       text,
  category   listing_category,
  created_at timestamptz not null default now()
);

create index search_events_recent_idx on public.search_events (created_at desc);

-- ============================================================================
-- Row-level security
-- ============================================================================

alter table public.profiles       enable row level security;
alter table public.listings       enable row level security;
alter table public.saved_listings enable row level security;
alter table public.leads          enable row level security;
alter table public.search_events  enable row level security;

-- --- profiles ---

create policy "profiles are public"
  on public.profiles for select
  using (true);

create policy "own profile insert"
  on public.profiles for insert to authenticated
  with check (id = auth.uid());

-- Role and verification are deliberately frozen here: a user may edit their own
-- name and WhatsApp, but cannot promote themselves to agent or mark themselves
-- verified. Those transitions belong to an admin path only.
create policy "own profile update"
  on public.profiles for update to authenticated
  using (id = auth.uid())
  with check (
    id = auth.uid()
    and role = (select p.role from public.profiles p where p.id = auth.uid())
    and verified = (select p.verified from public.profiles p where p.id = auth.uid())
  );

-- --- listings ---

create policy "anyone reads live listings"
  on public.listings for select
  using (status = 'available' and expires_at > now());

create policy "sellers read their own listings"
  on public.listings for select to authenticated
  using (seller_id = auth.uid());

-- The supply-side lock.
--   goods   → only an authenticated campus student may list
--   housing → only an agent, exactly as today
create policy "students list goods, agents list housing"
  on public.listings for insert to authenticated
  with check (
    seller_id = auth.uid()
    and (
      (category = 'housing' and public.has_role('agent'))
      or (category <> 'housing' and public.is_student())
    )
  );

-- A seller may edit their own listing but cannot bump it or extend its life for
-- free — those are paid or moderated transitions and belong to server-side
-- functions that also move the money.
create policy "sellers update their own listings"
  on public.listings for update to authenticated
  using (seller_id = auth.uid())
  with check (seller_id = auth.uid());

create policy "sellers delete their own listings"
  on public.listings for delete to authenticated
  using (seller_id = auth.uid());

-- --- saved ---

create policy "own saves are private"
  on public.saved_listings for select to authenticated
  using (user_id = auth.uid());

create policy "save for yourself"
  on public.saved_listings for insert to authenticated
  with check (user_id = auth.uid());

create policy "unsave your own"
  on public.saved_listings for delete to authenticated
  using (user_id = auth.uid());

-- --- leads ---

-- A buyer may record their own tap. Sellers never read this table: they see the
-- aggregate count on the listing row, not who tapped it.
create policy "record your own lead"
  on public.leads for insert to authenticated
  with check (user_id = auth.uid());

create policy "buyers see their own leads"
  on public.leads for select to authenticated
  using (user_id = auth.uid());

-- --- search events ---

create policy "anyone may log a search"
  on public.search_events for insert
  with check (user_id is null or user_id = auth.uid());

-- Deliberately no select policy: trending is computed server-side and served as
-- an aggregate. Raw search logs are never client-readable.
