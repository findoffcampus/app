-- ============================================================================
-- 0009 — the services economy: coins, streaks, challenges, polls, redemptions
--
-- Coins convert to real value. That single fact sets the rules for this whole
-- file, and they are stricter than anything in the marketplace half:
--
--   1. NOTHING the browser sends is trusted as a number. The client never
--      reports a score, never reports a coin amount, never reports a streak.
--      It reports CHOICES; the server decides what they were worth.
--
--   2. The answer key never leaves the database. `challenge_questions` has a
--      column-level grant that omits `correct_index`, so even a hand-written
--      REST call with the anon key cannot select it. The old engine shipped the
--      answers to the browser and multiplied a client-side score by two — that
--      is a free-airtime button once coins are redeemable.
--
--   3. Balances are moved ONLY by security-definer functions. There is no
--      insert/update/delete policy on wallets or the ledger for anybody. A
--      table nobody can write to cannot be written to wrongly.
--
--   4. Every award is idempotent and every earn path is capped by a unique
--      index, not by a check in application code. One attempt per quiz, one
--      vote per poll, one check-in per day — enforced by the schema, so a
--      replayed request is a constraint violation rather than free money.
--
--   5. Payout is escrow plus manual fulfilment. Requesting a swap debits the
--      coins into a redemption row in the same transaction and marks it
--      `requested`. No automated payout rail exists yet, deliberately: an
--      automatic disbursement bug is an overdraft, and there is no undo.
--
-- Safe to re-run.
-- ============================================================================

-- ----------------------------------------------------------------- enums ----

do $$ begin
  create type coin_reason as enum (
    'check_in', 'quiz', 'poll_win', 'referral', 'redemption', 'admin', 'reversal'
  );
exception when duplicate_object then null; end $$;

do $$ begin
  create type challenge_kind as enum ('cbt', 'poll');
exception when duplicate_object then null; end $$;

do $$ begin
  -- 'votes'    — whoever the campus picked wins (popularity polls)
  -- 'declared' — an admin enters the real-world outcome (an actual election)
  create type poll_resolution as enum ('votes', 'declared');
exception when duplicate_object then null; end $$;

do $$ begin
  create type redemption_status as enum ('requested', 'approved', 'paid', 'rejected');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------- config ----

-- Every number a user can turn into money lives here, not in JavaScript and not
-- in a function body. Changing the rate is then an UPDATE an admin can audit,
-- and the app cannot disagree with the server about what a coin is worth.
create table if not exists public.coin_config (
  key   text primary key,
  value integer not null check (value >= 0),
  note  text
);

insert into public.coin_config (key, value, note) values
  ('check_in_award',     5,    'coins for marking attendance once a day'),
  ('quiz_award_per_100', 100,  'coins for a perfect score; pro-rata below that'),
  ('min_streak_days',    7,    'consecutive check-ins required before a swap'),
  ('min_redeem_coins',   1000, 'smallest swap allowed'),
  ('naira_per_1000',     500,  'naira paid per 1000 coins — set before launch'),
  ('referral_award',     50,   'coins when an invited friend first checks in')
on conflict (key) do nothing;

alter table public.coin_config enable row level security;

drop policy if exists "coin config is public" on public.coin_config;
create policy "coin config is public"
  on public.coin_config for select using (true);

create or replace function public.coin_setting(p_key text)
returns integer
language sql
stable
security definer
set search_path = public
as $fn$ select value from public.coin_config where key = p_key $fn$;

-- --------------------------------------------------------------- wallets ----

create table if not exists public.coin_wallets (
  user_id         uuid primary key references public.profiles(id) on delete cascade,
  balance         integer not null default 0 check (balance >= 0),
  lifetime_earned integer not null default 0 check (lifetime_earned >= 0),
  updated_at      timestamptz not null default now()
);

comment on table public.coin_wallets is
  'Coins: EARNED by quizzing, polls and attendance; spent on redemptions. '
  'Deliberately not the same balance as credits, which are BOUGHT and spent on '
  'listings — otherwise quiz activity could be farmed into free listings.';

-- The ledger is the truth; the balance is a cache of it. Append-only.
create table if not exists public.coin_ledger (
  id            bigserial primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  delta         integer not null,
  reason        coin_reason not null,
  ref_type      text,
  ref_id        uuid,
  balance_after integer not null,
  created_at    timestamptz not null default now()
);

create index if not exists coin_ledger_user_idx
  on public.coin_ledger (user_id, created_at desc);

-- One award per user per source, forever. This is the actual anti-replay
-- mechanism: a duplicated request violates the index instead of paying twice.
create unique index if not exists coin_ledger_once_idx
  on public.coin_ledger (user_id, reason, ref_type, ref_id)
  where ref_id is not null;

alter table public.coin_wallets enable row level security;
alter table public.coin_ledger  enable row level security;

drop policy if exists "own coin wallet readable" on public.coin_wallets;
create policy "own coin wallet readable"
  on public.coin_wallets for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "own coin ledger readable" on public.coin_ledger;
create policy "own coin ledger readable"
  on public.coin_ledger for select to authenticated
  using (user_id = auth.uid());

-- No insert/update/delete policy on either table, for anyone, on purpose.
-- Both are written exclusively by the security-definer functions below.

-- --------------------------------------------------------------- streaks ----

create table if not exists public.streaks (
  user_id       uuid primary key references public.profiles(id) on delete cascade,
  current_days  integer not null default 0 check (current_days >= 0),
  longest_days  integer not null default 0 check (longest_days >= 0),
  last_check_in date,
  updated_at    timestamptz not null default now()
);

alter table public.streaks enable row level security;

drop policy if exists "own streak readable" on public.streaks;
create policy "own streak readable"
  on public.streaks for select to authenticated
  using (user_id = auth.uid());

-- ------------------------------------------------------------ challenges ----

-- Uploaded by an admin — from the admin panel, or by a script writing JSON.
-- Nothing about a challenge is hardcoded in the app; the app renders whatever
-- is in these rows.
create table if not exists public.challenges (
  id           uuid primary key default gen_random_uuid(),
  kind         challenge_kind not null,
  slug         text not null unique,
  title        text not null,
  subtitle     text,

  opens_at     timestamptz not null default now(),
  closes_at    timestamptz not null,

  -- CBT only: the code of the day, distributed through the owner's channels.
  -- Never selectable by a client — see the column grants at the end of this file.
  entry_code   text,
  duration_mins integer check (duration_mins is null or duration_mins > 0),

  -- Poll only.
  resolution   poll_resolution,
  winning_option_id uuid,
  resolved_at  timestamptz,

  -- Poll: flat coins to everyone who backed the winner.
  -- CBT: coins for 100%, scaled by the percentage scored.
  coin_award   integer not null default 0 check (coin_award >= 0),

  created_by   uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now()
);

create index if not exists challenges_live_idx
  on public.challenges (closes_at desc);

create table if not exists public.challenge_questions (
  id            uuid primary key default gen_random_uuid(),
  challenge_id  uuid not null references public.challenges(id) on delete cascade,
  idx           integer not null,
  prompt        text not null,
  options       jsonb not null,
  correct_index integer not null,
  explanation   text,
  unique (challenge_id, idx)
);

comment on column public.challenge_questions.correct_index is
  'NEVER granted to anon or authenticated. Read only inside grade_quiz().';

create table if not exists public.poll_options (
  id           uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  idx          integer not null,
  label        text not null,
  subtitle     text,
  image_url    text,
  unique (challenge_id, idx)
);

-- --------------------------------------------------------------- attempts ----

create table if not exists public.quiz_attempts (
  id            uuid primary key default gen_random_uuid(),
  challenge_id  uuid not null references public.challenges(id) on delete cascade,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  started_at    timestamptz not null default now(),
  submitted_at  timestamptz,
  score         integer,
  total         integer,
  percentage    integer,
  coins_awarded integer not null default 0,
  unique (challenge_id, user_id)          -- one attempt, ever
);

alter table public.quiz_attempts enable row level security;

drop policy if exists "own attempts readable" on public.quiz_attempts;
create policy "own attempts readable"
  on public.quiz_attempts for select to authenticated
  using (user_id = auth.uid());

-- No client insert: `start_attempt()` creates it, after checking the code.

alter table public.challenges          enable row level security;
alter table public.challenge_questions enable row level security;
alter table public.poll_options        enable row level security;

drop policy if exists "anyone reads open challenges" on public.challenges;
create policy "anyone reads open challenges"
  on public.challenges for select
  using (opens_at <= now());

drop policy if exists "admins write challenges" on public.challenges;
create policy "admins write challenges"
  on public.challenges for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

-- Questions are readable ONLY while you have an unsubmitted attempt open, and
-- even then the answer key is withheld by the column grant. Without this a
-- reader could pull the whole paper before the code was ever announced.
drop policy if exists "questions readable during your attempt" on public.challenge_questions;
create policy "questions readable during your attempt"
  on public.challenge_questions for select to authenticated
  using (exists (
    select 1 from public.quiz_attempts a
     where a.challenge_id = challenge_questions.challenge_id
       and a.user_id = auth.uid()
       and a.submitted_at is null
  ));

drop policy if exists "admins write questions" on public.challenge_questions;
create policy "admins write questions"
  on public.challenge_questions for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

drop policy if exists "poll options are public" on public.poll_options;
create policy "poll options are public"
  on public.poll_options for select using (true);

drop policy if exists "admins write poll options" on public.poll_options;
create policy "admins write poll options"
  on public.poll_options for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

-- ------------------------------------------------------------------ votes ----

create table if not exists public.poll_votes (
  challenge_id uuid not null references public.challenges(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  option_id    uuid not null references public.poll_options(id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (challenge_id, user_id)     -- one vote, and no second row
);

create index if not exists poll_votes_tally_idx
  on public.poll_votes (challenge_id, option_id);

alter table public.poll_votes enable row level security;

drop policy if exists "own vote readable" on public.poll_votes;
create policy "own vote readable"
  on public.poll_votes for select to authenticated
  using (user_id = auth.uid());

-- Deliberately NO update and NO delete policy. A vote cannot be changed once
-- cast, which is the product rule, enforced where it cannot be argued with.

-- Live tallies are public, but only in aggregate — who voted for whom is not.
--
-- A FUNCTION rather than a view, for two reasons. A view over `poll_votes`
-- would have to run as its owner to see past that table's row-level security,
-- and a view that does so is exactly what Supabase's security advisor flags;
-- it also relies on `security_invoker`, which only exists from Postgres 15.
-- A security-definer function says the same thing explicitly, works on any
-- version, and can only ever return counts.
create or replace function public.poll_tallies(p_challenge uuid)
returns table (
  option_id uuid,
  idx       integer,
  label     text,
  subtitle  text,
  image_url text,
  votes     integer
)
language sql
stable
security definer
set search_path = public
as $fn$
  select o.id, o.idx, o.label, o.subtitle, o.image_url,
         count(v.user_id)::integer
    from public.poll_options o
    left join public.poll_votes v on v.option_id = o.id
   where o.challenge_id = p_challenge
   group by o.id, o.idx, o.label, o.subtitle, o.image_url
   order by o.idx;
$fn$;

revoke all on function public.poll_tallies(uuid) from public;
grant execute on function public.poll_tallies(uuid) to anon, authenticated;

-- ------------------------------------------------------------ redemptions ----

create table if not exists public.coin_redemptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  coins        integer not null check (coins > 0),
  naira_value  integer not null check (naira_value >= 0),
  destination  text not null,
  status       redemption_status not null default 'requested',
  note         text,
  created_at   timestamptz not null default now(),
  settled_at   timestamptz
);

create index if not exists coin_redemptions_user_idx
  on public.coin_redemptions (user_id, created_at desc);

-- One open request at a time. Stops a double-tap becoming two payouts.
create unique index if not exists coin_redemptions_one_open_idx
  on public.coin_redemptions (user_id)
  where status in ('requested', 'approved');

alter table public.coin_redemptions enable row level security;

drop policy if exists "own redemptions readable" on public.coin_redemptions;
create policy "own redemptions readable"
  on public.coin_redemptions for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "admins manage redemptions" on public.coin_redemptions;
create policy "admins manage redemptions"
  on public.coin_redemptions for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

-- ========================================================== operations ====

-- The ONLY way coins move. Private: revoked from every client role at the end.
create or replace function public.award_coins(
  p_user   uuid,
  p_delta  integer,
  p_reason coin_reason,
  p_ref_type text default null,
  p_ref_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $fn$
declare
  new_balance integer;
begin
  insert into public.coin_wallets (user_id) values (p_user)
  on conflict (user_id) do nothing;

  -- Lock the row before reading it, or two concurrent awards both read the
  -- same balance and the second overwrites the first.
  update public.coin_wallets
     set balance         = balance + p_delta,
         lifetime_earned = lifetime_earned + greatest(p_delta, 0),
         updated_at      = now()
   where user_id = p_user
  returning balance into new_balance;

  insert into public.coin_ledger (user_id, delta, reason, ref_type, ref_id, balance_after)
  values (p_user, p_delta, p_reason, p_ref_type, p_ref_id, new_balance);

  return new_balance;
end;
$fn$;

-- --------------------------------------------------------------- check in ----

-- Mark attendance for today. Idempotent: calling it twice in a day is a no-op,
-- so a double tap or a retry cannot pay twice.
--
-- The day boundary is Lagos, not UTC. On UTC a student checking in at 00:30
-- local would be filed under the previous day and their streak would break for
-- no reason they could see.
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
  -- ref_id is the day, so the unique ledger index refuses a second award for
  -- the same date even if this function were somehow re-entered.
  bal := public.award_coins(
    auth.uid(), awarded, 'check_in', 'day',
    -- a stable uuid per user per day
    md5(auth.uid()::text || today::text)::uuid
  );

  return json_build_object(
    'already', false, 'current_days', s.current_days,
    'longest_days', s.longest_days, 'awarded', awarded,
    'balance', bal, 'checked_in_on', today
  );
end;
$fn$;

-- ------------------------------------------------------------- CBT: start ----

-- Verify the code of the day and open an attempt. Only after this returns can
-- the client read the questions at all — see the questions policy above.
create or replace function public.start_attempt(p_challenge uuid, p_code text)
returns uuid
language plpgsql
security definer
set search_path = public
as $fn$
declare
  c   public.challenges;
  aid uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in to take the challenge' using errcode = '42501';
  end if;

  select * into c from public.challenges where id = p_challenge;

  if c is null or c.kind <> 'cbt' then
    raise exception 'no such challenge';
  end if;
  if now() < c.opens_at or now() > c.closes_at then
    raise exception 'this challenge is not open';
  end if;
  -- Compared in the database. The code is never sent to a browser.
  if c.entry_code is not null
     and upper(trim(p_code)) <> upper(trim(c.entry_code)) then
    raise exception 'wrong code for today';
  end if;

  insert into public.quiz_attempts (challenge_id, user_id)
  values (p_challenge, auth.uid())
  on conflict (challenge_id, user_id) do nothing
  returning id into aid;

  if aid is null then
    select id into aid from public.quiz_attempts
     where challenge_id = p_challenge and user_id = auth.uid();
    if (select submitted_at from public.quiz_attempts where id = aid) is not null then
      raise exception 'you have already taken this challenge';
    end if;
  end if;

  return aid;
end;
$fn$;

-- ------------------------------------------------------------ CBT: submit ----

-- Grade on the server and award. The client sends CHOICES ONLY:
--   [{"question_id": "...", "choice": 2}, ...]
-- and gets back a result it had no ability to influence.
create or replace function public.submit_quiz(p_challenge uuid, p_responses jsonb)
returns json
language plpgsql
security definer
set search_path = public
as $fn$
declare
  c        public.challenges;
  a        public.quiz_attempts;
  n_total  integer;
  n_right  integer;
  pct      integer;
  award    integer;
  bal      integer;
begin
  if auth.uid() is null then
    raise exception 'sign in to submit' using errcode = '42501';
  end if;

  select * into c from public.challenges where id = p_challenge;
  if c is null or c.kind <> 'cbt' then raise exception 'no such challenge'; end if;

  select * into a from public.quiz_attempts
   where challenge_id = p_challenge and user_id = auth.uid() for update;

  if a is null then raise exception 'start the challenge first'; end if;
  if a.submitted_at is not null then raise exception 'already submitted'; end if;

  select count(*) into n_total
    from public.challenge_questions where challenge_id = p_challenge;

  -- The join is the grading. A response naming a question from another
  -- challenge, or an option that does not exist, simply fails to match.
  select count(*) into n_right
    from jsonb_array_elements(p_responses) r
    join public.challenge_questions q
      on q.id = (r ->> 'question_id')::uuid
     and q.challenge_id = p_challenge
   where q.correct_index = (r ->> 'choice')::integer;

  pct   := case when n_total = 0 then 0
                else round((n_right::numeric / n_total) * 100)::integer end;
  -- "100 coins for 100%" — 10% of the paper is 10 coins.
  award := floor(pct * coalesce(c.coin_award, 0) / 100.0)::integer;

  update public.quiz_attempts
     set submitted_at = now(), score = n_right, total = n_total,
         percentage = pct, coins_awarded = award
   where id = a.id;

  if award > 0 then
    bal := public.award_coins(auth.uid(), award, 'quiz', 'attempt', a.id);
  else
    select balance into bal from public.coin_wallets where user_id = auth.uid();
  end if;

  return json_build_object(
    'score', n_right, 'total', n_total, 'percentage', pct,
    'coins', award, 'balance', coalesce(bal, 0)
  );
end;
$fn$;

-- Review answers — ONLY after submitting, and only your own paper.
create or replace function public.attempt_review(p_challenge uuid)
returns table (question_id uuid, idx integer, correct_index integer, explanation text)
language sql
security definer
set search_path = public
as $fn$
  select q.id, q.idx, q.correct_index, q.explanation
    from public.challenge_questions q
   where q.challenge_id = p_challenge
     and exists (
       select 1 from public.quiz_attempts a
        where a.challenge_id = p_challenge
          and a.user_id = auth.uid()
          and a.submitted_at is not null)
   order by q.idx;
$fn$;

-- ------------------------------------------------------------ polls: vote ----

create or replace function public.cast_vote(p_challenge uuid, p_option uuid)
returns json
language plpgsql
security definer
set search_path = public
as $fn$
declare
  c public.challenges;
begin
  if auth.uid() is null then
    raise exception 'sign in to vote' using errcode = '42501';
  end if;

  select * into c from public.challenges where id = p_challenge;
  if c is null or c.kind <> 'poll' then raise exception 'no such poll'; end if;
  if now() < c.opens_at then raise exception 'voting has not opened'; end if;
  if now() > c.closes_at then raise exception 'voting has closed'; end if;

  if not exists (select 1 from public.poll_options
                  where id = p_option and challenge_id = p_challenge) then
    raise exception 'that option is not in this poll';
  end if;

  -- No ON CONFLICT DO UPDATE. A vote is final; a second attempt is refused
  -- rather than silently replacing the first.
  insert into public.poll_votes (challenge_id, user_id, option_id)
  values (p_challenge, auth.uid(), p_option);

  return json_build_object('option_id', p_option);
exception when unique_violation then
  raise exception 'you have already voted in this poll';
end;
$fn$;

-- --------------------------------------------------------- polls: resolve ----

-- Admin only. Closes a poll and pays everyone who backed the winner.
-- Idempotent: a resolved poll refuses to resolve again, so the payout cannot
-- be run twice.
create or replace function public.resolve_poll(
  p_challenge uuid,
  p_winner    uuid default null
)
returns json
language plpgsql
security definer
set search_path = public
as $fn$
declare
  c      public.challenges;
  winner uuid;
  paid   integer := 0;
  v      record;
begin
  if not public.has_role('admin') then
    raise exception 'admins only' using errcode = '42501';
  end if;

  select * into c from public.challenges where id = p_challenge for update;
  if c is null or c.kind <> 'poll' then raise exception 'no such poll'; end if;
  if c.resolved_at is not null then raise exception 'already resolved'; end if;

  if c.resolution = 'votes' then
    select option_id into winner from public.poll_votes
     where challenge_id = p_challenge
     group by option_id order by count(*) desc limit 1;
  else
    winner := p_winner;
  end if;

  if winner is null then raise exception 'a winning option is required'; end if;

  update public.challenges
     set winning_option_id = winner, resolved_at = now()
   where id = p_challenge;

  for v in select user_id from public.poll_votes
            where challenge_id = p_challenge and option_id = winner
  loop
    perform public.award_coins(
      v.user_id, c.coin_award, 'poll_win', 'poll', p_challenge);
    paid := paid + 1;
  end loop;

  return json_build_object('winner', winner, 'paid', paid, 'each', c.coin_award);
end;
$fn$;

-- ------------------------------------------------------------ redemptions ----

-- Ask to swap coins. The gate is checked HERE, in the same transaction that
-- debits — a UI that hides the button is a courtesy, not a control.
create or replace function public.request_redemption(
  p_coins       integer,
  p_destination text
)
returns json
language plpgsql
security definer
set search_path = public
as $fn$
declare
  min_coins  integer := coalesce(public.coin_setting('min_redeem_coins'), 1000);
  min_streak integer := coalesce(public.coin_setting('min_streak_days'), 7);
  rate       integer := coalesce(public.coin_setting('naira_per_1000'), 0);
  s          public.streaks;
  bal        integer;
  rid        uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in to swap coins' using errcode = '42501';
  end if;
  if p_destination is null or length(trim(p_destination)) < 6 then
    raise exception 'where should we send it?';
  end if;
  if p_coins < min_coins then
    raise exception 'the smallest swap is % coins', min_coins;
  end if;

  select * into s from public.streaks where user_id = auth.uid();
  if coalesce(s.current_days, 0) < min_streak then
    raise exception 'you need a % day streak to swap coins', min_streak;
  end if;

  select balance into bal from public.coin_wallets
   where user_id = auth.uid() for update;

  if coalesce(bal, 0) < p_coins then
    raise exception 'not enough coins';
  end if;

  insert into public.coin_redemptions (user_id, coins, naira_value, destination)
  values (auth.uid(), p_coins,
          floor(p_coins * rate / 1000.0)::integer, trim(p_destination))
  returning id into rid;

  -- Debit in the SAME transaction that records the request. There is no window
  -- in which a request exists and the coins are still spendable.
  perform public.award_coins(auth.uid(), -p_coins, 'redemption', 'redemption', rid);

  return json_build_object('id', rid, 'coins', p_coins,
                           'naira', floor(p_coins * rate / 1000.0)::integer);
end;
$fn$;

-- One call for everything the services home screen shows.
create or replace function public.services_summary()
returns json
language plpgsql
security definer
set search_path = public
as $fn$
declare
  today date := (now() at time zone 'Africa/Lagos')::date;
  s public.streaks;
  bal integer;
begin
  if auth.uid() is null then
    return json_build_object('signedIn', false, 'coins', 0, 'streak', 0,
                             'checkedInToday', false, 'canSwap', false);
  end if;

  select * into s from public.streaks where user_id = auth.uid();
  select balance into bal from public.coin_wallets where user_id = auth.uid();

  return json_build_object(
    'signedIn', true,
    'coins', coalesce(bal, 0),
    'streak', coalesce(s.current_days, 0),
    'longest', coalesce(s.longest_days, 0),
    'checkedInToday', s.last_check_in = today,
    'minStreak', public.coin_setting('min_streak_days'),
    'minCoins', public.coin_setting('min_redeem_coins'),
    'nairaPer1000', public.coin_setting('naira_per_1000'),
    'canSwap', coalesce(s.current_days, 0) >= public.coin_setting('min_streak_days')
               and coalesce(bal, 0) >= public.coin_setting('min_redeem_coins'),
    'openRedemption', exists (
      select 1 from public.coin_redemptions
       where user_id = auth.uid() and status in ('requested', 'approved'))
  );
end;
$fn$;

-- ================================================== grants and revocations ==
--
-- This block is the security boundary. Everything above describes intent; the
-- lines below are what a REST call with the public anon key actually runs into.

-- The answer key. Column-level grants are the only way to hide a column from a
-- role that can otherwise select the row, and RLS cannot do it.
revoke all on public.challenge_questions from anon, authenticated;
grant select (id, challenge_id, idx, prompt, options)
  on public.challenge_questions to authenticated;

-- The code of the day is likewise never selectable.
revoke all on public.challenges from anon, authenticated;
grant select (id, kind, slug, title, subtitle, opens_at, closes_at,
              duration_mins, resolution, winning_option_id, resolved_at,
              coin_award, created_at)
  on public.challenges to anon, authenticated;

-- Writing challenges is possible from a browser ONLY for an admin: the grant
-- opens the door, the "admins write challenges" policy is the lock. A Python
-- uploader using the service-role key bypasses both, which is the intended
-- path for bulk uploads and the only one that ever sees the answer key.
grant insert, update, delete on public.challenges          to authenticated;
grant insert, update, delete on public.challenge_questions to authenticated;
grant insert, update, delete on public.poll_options        to authenticated;

-- Balances, streaks and votes are readable (RLS narrows them to your own row)
-- but never writable from a client.
revoke insert, update, delete on public.coin_wallets     from anon, authenticated;
revoke insert, update, delete on public.coin_ledger      from anon, authenticated;
revoke insert, update, delete on public.streaks          from anon, authenticated;
revoke insert, update, delete on public.quiz_attempts    from anon, authenticated;
revoke update, delete         on public.poll_votes       from anon, authenticated;
revoke insert                 on public.poll_votes       from anon, authenticated;
revoke insert, update, delete on public.coin_redemptions from anon;

-- `award_coins` is the mint. No client may ever call it directly.
revoke all on function public.award_coins(uuid, integer, coin_reason, text, uuid)
  from anon, authenticated;

-- Everything a signed-in user is allowed to do, and nothing else.
grant execute on function public.check_in()                          to authenticated;
grant execute on function public.start_attempt(uuid, text)           to authenticated;
grant execute on function public.submit_quiz(uuid, jsonb)            to authenticated;
grant execute on function public.attempt_review(uuid)                to authenticated;
grant execute on function public.cast_vote(uuid, uuid)               to authenticated;
grant execute on function public.request_redemption(integer, text)   to authenticated;
grant execute on function public.services_summary()                  to anon, authenticated;
grant execute on function public.resolve_poll(uuid, uuid)            to authenticated;
grant execute on function public.coin_setting(text)                  to anon, authenticated;
