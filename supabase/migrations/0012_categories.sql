-- ============================================================================
-- 0012 — seller-defined categories
--
-- WHY THE ENUM HAD TO GO
--
-- `listings.category` was a Postgres enum with a fixed set of values. That is
-- the right shape for a hostel-listing app and the wrong shape for a platform
-- that sells anything: every new kind of thing a student wants to sell needed a
-- migration and a deploy, so in practice sellers just picked whichever of the
-- existing values was least wrong. Category stopped describing the item.
--
-- The column becomes `text`, and a `categories` table carries the metadata.
-- Sellers type their own; the ones that catch on earn a chip in the feed.
--
-- THE RANKING RULE
--
-- Chips show the top N categories by ACTIVE listings in the last 14 days, not
-- by all-time totals. Listings expire, so an all-time count ossifies: a
-- category that was busy in freshers' week would hold its chip forever while a
-- category that is busy today never earns one.
--
-- A category also needs a floor of active listings before it earns a chip.
-- Without it the first person to invent "vintage sneakers" gets a chip to
-- themselves, and the chip row — which is prime real estate on a phone — fills
-- up with categories of one.
--
-- Below the floor a category is still perfectly usable: it stays on the
-- listing, it is searchable, and it counts towards earning a chip later. It
-- just does not get a chip yet.
-- ============================================================================

-- ------------------------------------------------------------ categories ----

create table if not exists public.categories (
  -- The slug is the join key and the thing stored on the listing. Normalised
  -- on write so "Electronics", " electronics " and "electronics" cannot become
  -- three categories.
  slug         text primary key check (slug = lower(trim(slug)) and length(slug) between 2 and 40),

  -- What a human sees. First writer wins; an admin can tidy it later.
  label        text not null check (length(trim(label)) between 2 and 40),

  -- Set by an admin to force a category into the chip row regardless of count,
  -- for seeding a new campus or running a promotion.
  is_curated   boolean not null default false,

  -- Blocked categories stay on their listings but never earn a chip and never
  -- appear in autocomplete. For spam and for slurs.
  is_blocked   boolean not null default false,

  created_at   timestamptz not null default now(),
  created_by   uuid references public.profiles(id) on delete set null
);

comment on table public.categories is
  'Seller-defined categories. Rows are created on demand by publish_listing.';

-- ------------------------------------------------- listings.category → text --

-- POLICIES MUST COME DOWN FIRST.
--
-- Postgres refuses `ALTER COLUMN ... TYPE` on a column named in a row-level
-- security policy — "cannot alter type of a column used in a policy definition"
-- — and two policies name this one:
--
--   listings : "students list goods, agents list housing" tests category = 'housing'
--   requests : "signed in users post requests"            tests category::text
--
-- Both are dropped here and recreated verbatim below against the text column.
-- Recreating them is not optional tidying: they are the supply-side lock and
-- the one-open-request-per-category rule, and leaving either off would quietly
-- let anyone list housing.
drop policy if exists "students list goods, agents list housing" on public.listings;
drop policy if exists "signed in users post requests" on public.requests;

-- The check constraint names an enum literal; the index is rebuilt below.
alter table public.listings drop constraint if exists housing_has_no_condition;
alter table public.listings drop constraint if exists listings_category_fk;
drop index if exists public.listings_category_idx;
drop index if exists public.listings_category_recent_idx;

alter table public.listings
  alter column category type text using category::text;

alter table public.listings
  alter column category set default 'other';

-- Same treatment for the two tables that mirror the column.
alter table public.search_events
  alter column category type text using category::text;

alter table public.requests
  alter column category type text using category::text;

-- Housing is priced per year and carries no condition. Re-stated against text.
alter table public.listings add constraint housing_has_no_condition
  check (category <> 'housing' or condition is null);

-- ---- the two policies, restored ----

create policy "students list goods, agents list housing"
  on public.listings for insert to authenticated
  with check (
    seller_id = auth.uid()
    and (
      (category = 'housing' and public.has_role('agent'))
      or (category <> 'housing' and public.is_student())
    )
  );

create policy "signed in users post requests"
  on public.requests for insert to authenticated
  with check (
    user_id = auth.uid()
    and length(trim(text)) >= 4
    and not exists (
      select 1
      from public.requests r
      where r.user_id = auth.uid()
        and r.expires_at > now()
        and coalesce(r.category, 'any') = coalesce(category, 'any')
    )
  );

-- Every category a listing names must exist. This is what makes the counts
-- trustworthy — there is no way to end up with a listing in a category that the
-- categories table has never heard of.
insert into public.categories (slug, label, is_curated)
select distinct category, initcap(replace(category, '_', ' ')), true
  from public.listings
on conflict (slug) do nothing;

-- Seed the categories the app shipped with, so a fresh database has chips.
insert into public.categories (slug, label, is_curated) values
  ('housing',      'Housing',      true),
  ('furniture',    'Furniture',    true),
  ('electronics',  'Electronics',  true),
  ('books',        'Books',        true),
  ('fashion',      'Fashion',      true),
  ('food',         'Food',         true),
  ('services',     'Services',     true),
  ('other',        'Other',        true)
on conflict (slug) do nothing;

alter table public.listings drop constraint if exists listings_category_fk;
alter table public.listings
  add constraint listings_category_fk
  foreign key (category) references public.categories(slug)
  on update cascade;

create index if not exists listings_category_idx
  on public.listings (category) where status = 'available';

-- Ranking reads (category, created_at) for available rows only.
create index if not exists listings_category_recent_idx
  on public.listings (category, created_at desc)
  where status = 'available';

drop type if exists listing_category;

-- --------------------------------------------------------- normalisation ----

-- One definition of "the same category", used by both the write path and the
-- autocomplete. Anything that bypasses this reintroduces the duplicate-slug
-- problem the enum was protecting us from.
create or replace function public.normalise_category(p_raw text)
returns text
language sql
immutable
as $fn$
  select nullif(
    substring(
      regexp_replace(
        regexp_replace(lower(trim(p_raw)), '[^a-z0-9]+', '-', 'g'),
        '(^-+|-+$)', '', 'g'
      ) from 1 for 40
    ),
    ''
  )
$fn$;

-- Find or create. Called by the publish path, so a seller typing a brand new
-- category simply works rather than erroring.
create or replace function public.ensure_category(p_raw text)
returns text
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_slug  text := normalise_category(p_raw);
  v_label text := trim(p_raw);
begin
  -- The slug CHECK requires 2-40 characters, so a one-letter category would
  -- raise instead of falling back. A seller typing "a" should get a listing,
  -- not an error.
  if v_slug is null or length(v_slug) < 2 then
    return 'other';
  end if;

  insert into public.categories (slug, label, created_by)
  values (v_slug, v_label, auth.uid())
  on conflict (slug) do nothing;

  -- A blocked category silently becomes "other". Telling a spammer which of
  -- their words is blocked just teaches them the next one to try.
  if exists (select 1 from public.categories where slug = v_slug and is_blocked) then
    return 'other';
  end if;

  return v_slug;
end;
$fn$;

-- Listings are inserted directly by the client — there is no publish_listing
-- function to hang this off — so normalisation is a trigger. Doing it in the
-- app instead would mean any hand-written REST call could write "Electronics "
-- with a trailing space and fork the category, which is precisely the failure
-- the enum used to prevent.
create or replace function public.listings_normalise_category()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  new.category := public.ensure_category(new.category);
  return new;
end;
$fn$;

drop trigger if exists listings_category_trg on public.listings;
create trigger listings_category_trg
  before insert or update of category on public.listings
  for each row execute function public.listings_normalise_category();

-- ------------------------------------------------------------- chip list ----

-- The chip row. Curated categories first, then whatever students are actually
-- posting, and nothing that has not cleared the floor.
create or replace function public.top_categories(
  p_limit integer default 10,
  p_window interval default interval '14 days',
  p_min_active integer default 5
)
returns table (slug text, label text, active_count bigint, is_curated boolean)
language sql
stable
set search_path = public
as $fn$
  with counts as (
    select l.category as slug, count(*) as active_count
      from public.listings l
     where l.status = 'available'
       and l.created_at > now() - p_window
     group by l.category
  )
  select c.slug,
         c.label,
         coalesce(k.active_count, 0) as active_count,
         c.is_curated
    from public.categories c
    left join counts k on k.slug = c.slug
   where not c.is_blocked
     and (c.is_curated or coalesce(k.active_count, 0) >= p_min_active)
   order by c.is_curated desc, coalesce(k.active_count, 0) desc, c.label
   limit greatest(p_limit, 1)
$fn$;

-- Autocomplete for the studio. Prefix and substring, most-used first, so the
-- seller is steered onto an existing category instead of inventing a synonym.
create or replace function public.suggest_categories(p_q text, p_limit integer default 8)
returns table (slug text, label text, active_count bigint)
language sql
stable
set search_path = public
as $fn$
  with counts as (
    select l.category as slug, count(*) as active_count
      from public.listings l
     where l.status = 'available'
     group by l.category
  )
  select c.slug, c.label, coalesce(k.active_count, 0) as active_count
    from public.categories c
    left join counts k on k.slug = c.slug
   where not c.is_blocked
     and (p_q is null or trim(p_q) = '' or c.label ilike '%' || trim(p_q) || '%'
          or c.slug like normalise_category(p_q) || '%')
   order by (c.label ilike trim(coalesce(p_q, '')) || '%') desc,
            coalesce(k.active_count, 0) desc,
            c.label
   limit greatest(p_limit, 1)
$fn$;

-- ------------------------------------------------------------------ RLS ----

alter table public.categories enable row level security;

-- Everyone reads the category list, signed in or not — the chip row and the
-- autocomplete both need it before there is any session.
drop policy if exists categories_read on public.categories;
create policy categories_read on public.categories
  for select using (true);

-- Writes go through ensure_category (security definer) or an admin. There is
-- deliberately no direct insert policy: an open insert means anyone with the
-- anon key can fill the table with junk slugs.
drop policy if exists categories_admin_write on public.categories;
create policy categories_admin_write on public.categories
  for all
  using (public.has_role('admin'))
  with check (public.has_role('admin'));

grant execute on function public.top_categories(integer, interval, integer) to anon, authenticated;
grant execute on function public.suggest_categories(text, integer)          to anon, authenticated;
grant execute on function public.ensure_category(text)                      to authenticated;
grant execute on function public.normalise_category(text)                   to anon, authenticated;
