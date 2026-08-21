-- ============================================================================
-- 0006 — plain English in, a spec table out
--
-- Fixed columns cannot describe everything students trade. "Condition" is
-- meaningless for a haircut or a past-question PDF, and no schema will ever
-- anticipate the next thing someone sells.
--
-- So the seller writes one line, an AI turns it into rows, and the rows live in
-- jsonb. The database stops trying to know what a product is.
-- ============================================================================

alter table public.listings
  -- What the seller actually typed. Kept verbatim and forever: it is the
  -- fallback when extraction fails, and the only thing we know is truly theirs.
  add column description text check (description is null or length(description) <= 300),

  -- [{ "label": "RAM", "value": "8GB" }, ...] — reviewed by the seller before
  -- publishing, never written straight from the model.
  add column specs jsonb not null default '[]'::jsonb,

  -- Whether a human confirmed the table. Unreviewed rows are never shown as
  -- fact; this is what separates "the seller says" from "a model guessed".
  add column specs_reviewed boolean not null default false;

comment on column public.listings.specs is
  'Seller-approved spec rows extracted from their description. Never displayed unless specs_reviewed.';

-- Condition stops being required by convention: it is already nullable, but the
-- constraint below made it impossible for housing. Widen that to anything the
-- seller did not classify, so a service or a plate of food simply has none.
alter table public.listings
  drop constraint if exists housing_has_no_condition;

-- Specs are searched as text, so a GIN index over the flattened values keeps
-- "512 SSD" findable without a second table.
create index listings_specs_idx on public.listings using gin (specs jsonb_path_ops);

-- ---------------------------------------------------------------- limits ----

-- One extraction per listing draft is plenty, but a client loop could still run
-- up a bill. The Edge Function checks this table before calling the model.
create table public.ai_usage (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  day        date not null default current_date,
  calls      integer not null default 0,
  primary key (user_id, day)
);

alter table public.ai_usage enable row level security;

create policy "own usage readable"
  on public.ai_usage for select to authenticated
  using (user_id = auth.uid());

-- Only the Edge Function writes here, through the service role. No client path
-- can reset or inflate its own count.
create or replace function public.bump_ai_usage(p_user_id uuid, p_limit integer default 40)
returns boolean
language plpgsql
security definer
set search_path = public
as $fn$
declare
  used integer;
begin
  insert into public.ai_usage (user_id, day, calls)
  values (p_user_id, current_date, 1)
  on conflict (user_id, day) do update
    set calls = public.ai_usage.calls + 1
  returning calls into used;

  return used <= p_limit;
end;
$fn$;

revoke all on function public.bump_ai_usage(uuid, integer) from public;
revoke all on function public.bump_ai_usage(uuid, integer) from anon, authenticated;
