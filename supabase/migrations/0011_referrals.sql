-- ============================================================================
-- 0011 — referrals
--
-- Invite a friend, get coins. The whole design turns on ONE decision:
--
--   THE REFERRER IS PAID WHEN THE FRIEND BECOMES ACTIVE, NOT WHEN THEY SIGN UP.
--
-- The owner's framing was exact: "we need active users not dormant emails." A
-- referral bonus that pays on signup is a bounty on creating accounts, and the
-- cheapest way to collect it is to create them yourself. Since coins convert to
-- cash, that is not a growth-hacking annoyance, it is a way to withdraw money
-- from the business for the price of a few email addresses.
--
-- So the reward is attached to the one thing a fake account will not do:
-- come back on separate days. A friend must reach a streak of
-- `referral_min_streak` days (3 by default) before anybody is paid. Three days
-- means three real visits on three real dates — a bot farm can do it, but not
-- cheaply, and not without looking exactly like the engagement we wanted anyway.
--
-- BOTH SIDES ARE PAID AT THAT SAME MOMENT. Paying the friend at signup would
-- reintroduce the same bounty from the other direction.
--
-- Safe to re-run.
-- ============================================================================

-- ------------------------------------------------------------ the config ----

insert into public.coin_config (key, value, note) values
  ('referral_min_streak', 3,  'days the invited friend must check in before anyone is paid'),
  ('referral_friend_award', 25, 'coins the invited friend gets when they qualify')
on conflict (key) do nothing;

-- `referral_award` (the referrer's side) already exists from 0009.

-- --------------------------------------------------------------- the code ----

-- A short, stable, LOOKUPABLE code. The first version of this screen derived a
-- code from a slice of the user's uuid, which reads fine but cannot be searched
-- for: resolving it back would mean scanning every profile with a prefix match.
-- Storing it makes the lookup an index hit and lets a code be reissued if one
-- ever has to be burned.
alter table public.profiles
  add column if not exists referral_code text,
  add column if not exists referred_by   uuid references public.profiles(id) on delete set null;

create unique index if not exists profiles_referral_code_idx
  on public.profiles (referral_code) where referral_code is not null;

create index if not exists profiles_referred_by_idx
  on public.profiles (referred_by) where referred_by is not null;

-- Ambiguity-free alphabet: no O/0, no I/1/L. A code gets read aloud and typed
-- from a WhatsApp message, and "did you mean zero or oh" is a support ticket.
create or replace function public.make_referral_code()
returns text
language plpgsql
volatile
as $fn$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  candidate text;
  i integer;
begin
  loop
    candidate := '';
    for i in 1..6 loop
      candidate := candidate || substr(alphabet, 1 + floor(random() * length(alphabet))::integer, 1);
    end loop;
    exit when not exists (select 1 from public.profiles where referral_code = candidate);
  end loop;
  return candidate;
end;
$fn$;

-- Backfill anyone who already has a profile.
update public.profiles
   set referral_code = public.make_referral_code()
 where referral_code is null;

-- And issue one to everybody from here on.
create or replace function public.assign_referral_code()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
begin
  if new.referral_code is null then
    new.referral_code := public.make_referral_code();
  end if;
  return new;
end;
$fn$;

drop trigger if exists profiles_referral_code on public.profiles;
create trigger profiles_referral_code
  before insert on public.profiles
  for each row execute function public.assign_referral_code();

-- ---------------------------------------------------------------- claiming ----

-- Record who invited you. Called once, right after signing in for the first
-- time, with the code from the invite link.
--
-- Every rule that stops this being free money is checked here rather than in the
-- app, because the app is not where someone attacking this will be standing:
--   * you cannot claim twice — `referred_by` must still be null
--   * you cannot refer yourself
--   * you cannot claim after you are already established, which would let
--     existing users pair up and mine each other
create or replace function public.claim_referral(p_code text)
returns json
language plpgsql
security definer
set search_path = public
as $fn$
declare
  me      public.profiles;
  ref_id  uuid;
  s       public.streaks;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;

  select * into me from public.profiles where id = auth.uid() for update;

  if me.referred_by is not null then
    return json_build_object('ok', false, 'reason', 'already_claimed');
  end if;

  select id into ref_id from public.profiles
   where referral_code = upper(trim(p_code));

  if ref_id is null then
    return json_build_object('ok', false, 'reason', 'unknown_code');
  end if;
  if ref_id = auth.uid() then
    return json_build_object('ok', false, 'reason', 'self');
  end if;

  -- A referral is for NEW people. Someone who has already been checking in for
  -- days was not invited by this link, whatever the URL says.
  select * into s from public.streaks where user_id = auth.uid();
  if coalesce(s.current_days, 0) > 1 or coalesce(s.longest_days, 0) > 1 then
    return json_build_object('ok', false, 'reason', 'not_new');
  end if;

  update public.profiles set referred_by = ref_id where id = auth.uid();

  return json_build_object('ok', true);
end;
$fn$;

-- --------------------------------------------------------------- the payout ----

-- Pay both sides once the invited friend has genuinely turned up.
--
-- Private. Called from `check_in()` only, and only at the moment a streak
-- reaches the threshold. The unique ledger index on
-- (user_id, reason, ref_type, ref_id) is what makes it impossible to pay twice
-- for the same friend, no matter how this is reached.
create or replace function public.settle_referral(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  ref_id    uuid;
  need      integer := coalesce(public.coin_setting('referral_min_streak'), 3);
  days      integer;
begin
  select referred_by into ref_id from public.profiles where id = p_user;
  if ref_id is null then return; end if;

  select current_days into days from public.streaks where user_id = p_user;
  if coalesce(days, 0) < need then return; end if;

  -- ref_id on the ledger row is the FRIEND, so a referrer earns once per
  -- person they bring — and a second call for the same friend collides.
  begin
    perform public.award_coins(
      ref_id, coalesce(public.coin_setting('referral_award'), 0),
      'referral', 'friend', p_user);
  exception when unique_violation then
    return;                                  -- already paid for this friend
  end;

  perform public.award_coins(
    p_user, coalesce(public.coin_setting('referral_friend_award'), 0),
    'referral', 'joined', ref_id);
end;
$fn$;

-- ------------------------------------------------- check_in, now settling ----

-- Same function as 0009 with one line added at the end. Repeated in full
-- because `create or replace` cannot patch a body.
create or replace function public.check_in()
returns json
language plpgsql
security definer
set search_path = public
as $fn$
declare
  today      date := (now() at time zone 'Africa/Lagos')::date;
  s          public.streaks;
  awarded    integer := 0;
  bal        integer;
begin
  if auth.uid() is null then
    raise exception 'sign in to check in' using errcode = '42501';
  end if;

  insert into public.streaks (user_id) values (auth.uid())
  on conflict (user_id) do nothing;

  select * into s from public.streaks where user_id = auth.uid() for update;

  if s.last_check_in = today then
    select balance into bal from public.coin_wallets where user_id = auth.uid();
    return json_build_object(
      'already', true, 'current_days', s.current_days,
      'longest_days', s.longest_days, 'awarded', 0,
      'balance', coalesce(bal, 0), 'checked_in_on', today
    );
  end if;

  update public.streaks
     set current_days = case when s.last_check_in = today - 1
                             then s.current_days + 1 else 1 end,
         longest_days = greatest(s.longest_days,
                          case when s.last_check_in = today - 1
                               then s.current_days + 1 else 1 end),
         last_check_in = today,
         updated_at = now()
   where user_id = auth.uid()
  returning * into s;

  awarded := coalesce(public.coin_setting('check_in_award'), 0);
  bal := public.award_coins(
    auth.uid(), awarded, 'check_in', 'day',
    md5(auth.uid()::text || today::text)::uuid
  );

  -- The friend has turned up again. If this is the day they qualify, pay the
  -- person who invited them.
  perform public.settle_referral(auth.uid());

  select balance into bal from public.coin_wallets where user_id = auth.uid();

  return json_build_object(
    'already', false, 'current_days', s.current_days,
    'longest_days', s.longest_days, 'awarded', awarded,
    'balance', coalesce(bal, 0), 'checked_in_on', today
  );
end;
$fn$;

-- ------------------------------------------------------------------ status ----

-- What the refer screen shows: your code, how many you have brought, how many
-- have actually qualified, and what the rules are.
create or replace function public.referral_status()
returns json
language plpgsql
security definer
set search_path = public
as $fn$
declare
  code    text;
  invited integer;
  active  integer;
  need    integer := coalesce(public.coin_setting('referral_min_streak'), 3);
begin
  if auth.uid() is null then
    return json_build_object('signedIn', false, 'minStreak', need);
  end if;

  select referral_code into code from public.profiles where id = auth.uid();

  select count(*) into invited
    from public.profiles where referred_by = auth.uid();

  -- "Qualified" means we have actually paid for them, which is the only
  -- definition that cannot drift from the ledger.
  select count(*) into active
    from public.coin_ledger
   where user_id = auth.uid() and reason = 'referral' and ref_type = 'friend';

  return json_build_object(
    'signedIn', true,
    'code', code,
    'invited', invited,
    'qualified', active,
    'minStreak', need,
    'award', public.coin_setting('referral_award'),
    'friendAward', public.coin_setting('referral_friend_award')
  );
end;
$fn$;

-- ------------------------------------------------------------------ grants ----

revoke all on function public.settle_referral(uuid)    from anon, authenticated;
revoke all on function public.make_referral_code()     from anon, authenticated;

grant execute on function public.claim_referral(text)  to authenticated;
grant execute on function public.referral_status()     to anon, authenticated;

-- `referral_code` is readable — it has to be, to be shared. `referred_by` is
-- not something a client needs, but the existing "profiles are public" policy
-- exposes whole rows, so narrow the grant to the columns that were already
-- meant to be public plus the code.
revoke all on public.profiles from anon, authenticated;
grant select (id, display_name, role, verified, whatsapp, created_at, referral_code)
  on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;
