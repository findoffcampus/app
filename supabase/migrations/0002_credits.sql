-- ============================================================================
-- 0002 — credits
--
-- ONE balance. It pays to list (priced by card size) and it pays to bump.
-- There is no second marketplace currency. Coins, earned in the CBT and spent
-- on airtime, are a separate thing entirely and do not live here.
--
-- Two pots inside that one balance, and the distinction matters:
--
--   granted   — the free daily allowance. Resets. Spent FIRST.
--   purchased — bought with real money. NEVER expires.
--
-- If a paid balance vanished at midnight that is a refund request and a trust
-- problem, so the reset only ever touches the granted pot.
-- ============================================================================

create type credit_reason as enum (
  'daily_grant', 'purchase', 'listing', 'bump', 'relist', 'refund', 'admin'
);

-- ------------------------------------------------------------- wallets ----

create table public.wallets (
  user_id           uuid primary key references public.profiles(id) on delete cascade,
  granted           integer not null default 0 check (granted >= 0),
  purchased         integer not null default 0 check (purchased >= 0),
  granted_refreshed date    not null default current_date,
  updated_at        timestamptz not null default now()
);

comment on table public.wallets is
  'One credits balance per user, split into a resetting grant and permanent purchased credits.';

-- -------------------------------------------------------------- ledger ----

-- Every movement, in both directions, with what it was for. The balance is a
-- cache of this table; if they ever disagree the ledger is right.
create table public.credit_ledger (
  id          bigserial primary key,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  delta       integer not null,
  reason      credit_reason not null,
  listing_id  uuid references public.listings(id) on delete set null,
  balance_after integer not null,
  created_at  timestamptz not null default now()
);

create index credit_ledger_user_idx on public.credit_ledger (user_id, created_at desc);

-- --------------------------------------------------------------- pricing --

-- Costs are all divisors of the daily grant, so a balance can always be spent
-- down to exactly zero. With a grant of 24 and costs of 4/6/8/12 there is no
-- combination that strands unusable credits, which is what made an earlier
-- 25/13/8 scheme feel broken.
create table public.credit_prices (
  key   text primary key,
  cost  integer not null check (cost > 0)
);

insert into public.credit_prices (key, cost) values
  ('listing_short',    4),
  ('listing_medium',   6),
  ('listing_tall',     8),
  ('listing_featured', 12),
  ('bump_24h',         8),
  ('relist',           2)     -- cheaper: the video is already stored and encoded
on conflict (key) do nothing;

-- ========================================================== operations ====

-- Refresh the daily grant. Idempotent: calling it twice in a day does nothing
-- the second time, so it is safe to call on every app open rather than needing
-- a scheduled job that might not run.
create or replace function public.refresh_daily_credits(grant_size integer default 24)
returns public.wallets
language plpgsql
security definer
set search_path = public
as $fn$
declare
  w public.wallets;
begin
  insert into public.wallets (user_id, granted, granted_refreshed)
  values (auth.uid(), grant_size, current_date)
  on conflict (user_id) do nothing;

  update public.wallets
     set granted = grant_size,
         granted_refreshed = current_date,
         updated_at = now()
   where user_id = auth.uid()
     and granted_refreshed < current_date
  returning * into w;

  if found then
    insert into public.credit_ledger (user_id, delta, reason, balance_after)
    values (auth.uid(), grant_size - 0, 'daily_grant', w.granted + w.purchased);
  else
    select * into w from public.wallets where user_id = auth.uid();
  end if;

  return w;
end;
$fn$;

-- Spend credits atomically.
--
-- The debit and whatever it pays for must succeed or fail together — there must
-- be no state where credits left a wallet and the listing did not go live, or
-- the reverse. The row lock plus a single transaction is what guarantees that;
-- two concurrent spends cannot both see the same balance.
create or replace function public.spend_credits(
  price_key   text,
  p_listing_id uuid default null,
  p_reason    credit_reason default 'listing'
)
returns integer
language plpgsql
security definer
set search_path = public
as $fn$
declare
  cost        integer;
  w           public.wallets;
  from_grant  integer;
  from_paid   integer;
  new_balance integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  select c.cost into cost from public.credit_prices c where c.key = price_key;
  if cost is null then
    raise exception 'unknown price key: %', price_key;
  end if;

  -- Lock this wallet for the transaction. Without it, two uploads fired at the
  -- same moment could both read the old balance and both succeed.
  select * into w from public.wallets where user_id = auth.uid() for update;

  if w is null then
    raise exception 'no wallet';
  end if;

  if (w.granted + w.purchased) < cost then
    raise exception 'insufficient credits: need %, have %', cost, w.granted + w.purchased
      using errcode = 'check_violation';
  end if;

  -- Spend the free grant first so paid credits survive as long as possible.
  from_grant := least(w.granted, cost);
  from_paid  := cost - from_grant;

  update public.wallets
     set granted   = granted - from_grant,
         purchased = purchased - from_paid,
         updated_at = now()
   where user_id = auth.uid()
  returning granted + purchased into new_balance;

  insert into public.credit_ledger (user_id, delta, reason, listing_id, balance_after)
  values (auth.uid(), -cost, p_reason, p_listing_id, new_balance);

  return new_balance;
end;
$fn$;

-- Adding credits is server-side only: purchases and refunds arrive through a
-- payment webhook, never from the client. There is deliberately no client-
-- callable path that increases a balance.
create or replace function public.grant_credits(
  p_user_id uuid,
  p_amount  integer,
  p_reason  credit_reason
)
returns integer
language plpgsql
security definer
set search_path = public
as $fn$
declare
  new_balance integer;
begin
  if p_amount <= 0 then
    raise exception 'amount must be positive';
  end if;

  insert into public.wallets (user_id, purchased)
  values (p_user_id, p_amount)
  on conflict (user_id) do update
    set purchased = public.wallets.purchased + p_amount,
        updated_at = now()
  returning granted + purchased into new_balance;

  insert into public.credit_ledger (user_id, delta, reason, balance_after)
  values (p_user_id, p_amount, p_reason, new_balance);

  return new_balance;
end;
$fn$;

revoke execute on function public.grant_credits(uuid, integer, credit_reason) from anon, authenticated;

-- ============================================================================
-- Row-level security
-- ============================================================================

alter table public.wallets       enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.credit_prices enable row level security;

-- A user may READ their own balance. No client-side write path exists at all:
-- every movement goes through the security-definer functions above, so a
-- balance can never be edited directly.
create policy "own wallet readable"
  on public.wallets for select to authenticated
  using (user_id = auth.uid());

create policy "own ledger readable"
  on public.credit_ledger for select to authenticated
  using (user_id = auth.uid());

-- Prices are public so the UI can show what a card size costs before upload.
create policy "prices are public"
  on public.credit_prices for select
  using (true);
