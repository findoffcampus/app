-- ============================================================================
-- 0007 — requests
--
-- The marketplace inverted: a buyer says what they want and sellers answer with
-- a listing. On a thin campus catalogue this is worth more than ranking work,
-- because it tells sellers what to stock instead of leaving them to guess.
--
-- Deliberately NOT a chat. One line, no threads, no replies — a conversation
-- surface invites off-topic noise and hands us moderation work with no revenue
-- attached. A request is answered by listing the thing.
--
-- Everything expires after 48 hours: the board stays fresh, the table stays
-- small, and bad content evaporates without anyone intervening.
--
-- Safe to re-run.
-- ============================================================================

create table if not exists public.requests (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,

  text        text not null check (length(trim(text)) between 4 and 140),
  category    listing_category,
  budget_max  integer check (budget_max is null or budget_max >= 0),

  reply_count integer not null default 0,

  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '48 hours'
);

-- ----------------------------------------------------------------- indexes --

-- No `where expires_at > now()` here.
-- An index predicate must be IMMUTABLE and `now()` is only STABLE, so Postgres
-- rejects it outright (42P17). A plain descending index serves the same query
-- fine — the planner still uses it for `expires_at > now()` at read time.
drop index if exists public.requests_live_idx;
create index requests_live_idx on public.requests (expires_at desc);

drop index if exists public.requests_user_idx;
create index requests_user_idx on public.requests (user_id, created_at desc);

-- The "one open request per category" rule cannot be a unique index for the
-- same reason: deciding what counts as open needs `now()`. It lives in the
-- insert policy below instead, where a subquery is allowed.
drop index if exists public.requests_one_per_category;

alter table public.requests enable row level security;

-- ---------------------------------------------------------------- policies --

drop policy if exists "anyone reads live requests" on public.requests;
create policy "anyone reads live requests"
  on public.requests for select
  using (expires_at > now());

-- Posting needs an account but NOT a student address. The student lock governs
-- who SELLS; buyers are the demand side, and demand is the scarce thing.
--
-- The NOT EXISTS clause is the one-per-category rule. Enforced here rather than
-- by a constraint so that "open" can mean "not yet expired".
drop policy if exists "signed in users post requests" on public.requests;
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
        and coalesce(r.category::text, 'any') = coalesce(category::text, 'any')
    )
  );

drop policy if exists "authors edit their own requests" on public.requests;
create policy "authors edit their own requests"
  on public.requests for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "authors delete their own requests" on public.requests;
create policy "authors delete their own requests"
  on public.requests for delete to authenticated
  using (user_id = auth.uid());

-- ----------------------------------------------------------------- cleanup --

-- Expiry is enforced by the read policy, so a missed sweep is a storage
-- question, never a correctness one.
create or replace function public.purge_expired_requests()
returns integer
language plpgsql
security definer
set search_path = public
as $fn$
declare
  removed integer;
begin
  delete from public.requests where expires_at < now() - interval '1 day';
  get diagnostics removed = row_count;
  return removed;
end;
$fn$;

revoke all on function public.purge_expired_requests() from public;
revoke all on function public.purge_expired_requests() from anon, authenticated;
