-- ============================================================================
-- 0003 — close two ways to mint credits
--
-- Both bugs were mine, in 0002, and both are exploitable by any signed-in user.
-- Credits will be bought with real money, so these are money bugs.
--
-- BUG 1: `revoke ... from anon, authenticated` does not work.
--   Postgres grants EXECUTE on a new function to PUBLIC. Revoking from the anon
--   and authenticated roles leaves the PUBLIC grant untouched, and those roles
--   still inherit it. Confirmed against the live database: calling
--   grant_credits with the anon key returned a foreign-key error rather than a
--   permission error — it was executing. With a real user id (profiles are
--   public-readable, so anyone can find their own) it would have succeeded and
--   credited an arbitrary amount.
--
-- BUG 2: `refresh_daily_credits(grant_size integer default 24)` takes the grant
--   size FROM THE CALLER. Anyone could call it with 999999. A parameter a
--   client can set is not a policy, it is a suggestion.
-- ============================================================================

-- ------------------------------------------------- the grant is server-side --

insert into public.credit_prices (key, cost)
values ('daily_grant', 24)
on conflict (key) do update set cost = excluded.cost;

-- ---------------------------------------------- refresh takes no arguments --

drop function if exists public.refresh_daily_credits(integer);

create or replace function public.refresh_daily_credits()
returns public.wallets
language plpgsql
security definer
set search_path = public
as $fn$
declare
  w          public.wallets;
  grant_size integer;
begin
  if auth.uid() is null then
    raise exception 'not authenticated';
  end if;

  -- Read from the table, never from the caller.
  select cost into grant_size from public.credit_prices where key = 'daily_grant';
  grant_size := coalesce(grant_size, 24);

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
    values (auth.uid(), grant_size, 'daily_grant', w.granted + w.purchased);
  else
    select * into w from public.wallets where user_id = auth.uid();
  end if;

  return w;
end;
$fn$;

-- ------------------------------------------- lock the privileged functions --

-- Revoke from PUBLIC, which is where the grant actually lives. Revoking from
-- anon and authenticated alone leaves the inherited PUBLIC grant in place —
-- that was the bug.
revoke all on function public.grant_credits(uuid, integer, credit_reason) from public;
revoke all on function public.grant_credits(uuid, integer, credit_reason) from anon, authenticated;

-- The two legitimate client paths are granted deliberately and narrowly.
revoke all on function public.refresh_daily_credits() from public;
grant execute on function public.refresh_daily_credits() to authenticated;

revoke all on function public.spend_credits(text, uuid, credit_reason) from public;
grant execute on function public.spend_credits(text, uuid, credit_reason) to authenticated;

-- Nobody may write prices from a client. Reading stays public so the studio can
-- show what a card size costs before upload.
revoke insert, update, delete on public.credit_prices from anon, authenticated;
