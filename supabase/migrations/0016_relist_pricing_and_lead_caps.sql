-- ============================================================================
-- 0016 — relisting costs MORE, and a listing has a lead ceiling
--
-- RELIST PRICING, REVERSED
--
-- 0002 priced `relist` at a flat 2 credits, cheaper than any new listing, on the
-- reasoning that the video is already uploaded and encoded so it costs us less
-- to serve. That reasoning is wrong here, and the owner reversed it.
--
-- Marginal cost is the wrong basis for this price. Feed space is the scarce
-- resource, and the price is the lever that decides who gets it — so it should
-- reflect what the platform wants more or less of, not what the action costs us.
--
--   * An item that did not sell in a week is, by revealed preference, not in
--     demand. Giving it another week is a worse use of the feed than a fresh
--     listing would be, and the price should say so.
--
--   * Cheap relisting is an advertising loophole. A shop posts one short video
--     of its best product, funnels students to its own store, takes the
--     transaction off-platform, and relists every week forever. At 2 credits
--     that is the cheapest advertising in Ile-Ife, paid for by the sellers we
--     actually want. At 1.5× the listing price it stops being a strategy.
--
-- Relisting is therefore priced BY CARD SIZE, at 1.5× what that size costs to
-- post. Relisting smaller is still allowed and still cheaper, which keeps the
-- honest case — a student whose mattress did not sell — affordable.
--
-- LEAD CEILINGS
--
-- A listing can only absorb so much demand before the extra is wasted: nobody
-- sells one mattress to forty people. Past that point the impressions would be
-- better spent on somebody else's listing, which is the same supply-side
-- argument as the exploration floor.
--
-- So a listing leaves the feed once it has taken its fill of leads. Bigger
-- cards carry a higher ceiling, because that is part of what the larger card
-- was paid for — it buys reach AND the demand that reach converts.
-- ============================================================================

-- -------------------------------------------------------- relist pricing ----

insert into public.credit_prices (key, cost) values
  ('relist_short',    6),   -- listing_short    is 4
  ('relist_medium',   9),   -- listing_medium   is 6
  ('relist_tall',    12),   -- listing_tall     is 8
  ('relist_featured', 18)   -- listing_featured is 12
on conflict (key) do update set cost = excluded.cost;

-- The old flat key stays in the table so nothing referencing it breaks, but it
-- is repriced to the cheapest relist rather than left as a 2-credit back door.
update public.credit_prices set cost = 6 where key = 'relist';

-- ----------------------------------------------------------- lead ceiling ----

alter table public.listings
  add column if not exists max_leads integer;

comment on column public.listings.max_leads is
  'Verified leads this listing may take before it leaves the feed. NULL means the card-size default.';

create or replace function public.default_max_leads(p_size card_size)
returns integer
language sql
immutable
as $fn$
  select case p_size
    when 'short'    then 6
    when 'medium'   then 10
    when 'tall'     then 15
    when 'featured' then 25
    else 10
  end
$fn$;

update public.listings
   set max_leads = public.default_max_leads(card_size)
 where max_leads is null;

alter table public.listings
  add constraint max_leads_sane check (max_leads is null or max_leads between 1 and 500);

-- Keep the ceiling in step with the card size, including after a relist at a
-- different size. Only when an admin has not overridden it by hand.
create or replace function public.listings_sync_max_leads()
returns trigger
language plpgsql
as $fn$
begin
  if new.max_leads is null
     or (tg_op = 'UPDATE'
         and new.card_size is distinct from old.card_size
         and old.max_leads = public.default_max_leads(old.card_size)) then
    new.max_leads := public.default_max_leads(new.card_size);
  end if;
  return new;
end;
$fn$;

drop trigger if exists listings_max_leads_trg on public.listings;
create trigger listings_max_leads_trg
  before insert or update of card_size on public.listings
  for each row execute function public.listings_sync_max_leads();

-- ------------------------------------------------------- relist, repriced ----

create or replace function public.relist_listing(p_listing_id uuid, p_card_size card_size default null)
returns public.listings
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_listing public.listings;
  v_size    card_size;
begin
  select * into v_listing
    from public.listings
   where id = p_listing_id and seller_id = auth.uid()
   for update;

  if not found then
    raise exception 'Listing not found' using errcode = 'no_data_found';
  end if;

  if v_listing.purged_at is not null then
    raise exception 'The video for this listing has been deleted — please upload it again'
      using errcode = 'check_violation';
  end if;

  -- Relisting smaller is allowed and cheaper. Somebody whose item genuinely did
  -- not sell should be able to keep it alive without paying the featured rate
  -- again; the shop trying to buy permanent ad space cannot do so cheaply at
  -- any size.
  v_size := coalesce(p_card_size, v_listing.card_size);

  perform public.spend_credits(
    'relist_' || v_size::text,
    p_listing_id,
    'relist'::credit_reason
  );

  update public.listings
     set status       = 'available',
         card_size    = v_size,
         feed_until   = now() + interval '7 days',
         expires_at   = now() + interval '14 days',
         relist_count = relist_count + 1,
         sold_at      = null,
         -- A relist buys a fresh allowance of demand, not a continuation of the
         -- old one; otherwise a listing at its ceiling would relist straight
         -- back out of the feed and the credits would buy nothing.
         lead_count   = 0
   where id = p_listing_id
  returning * into v_listing;

  return v_listing;
end;
$fn$;

drop function if exists public.relist_listing(uuid);
grant execute on function public.relist_listing(uuid, card_size) to authenticated;

-- What a relist would cost, so the button can say the price before it is tapped.
create or replace function public.relist_price(p_size card_size)
returns integer
language sql
stable
set search_path = public
as $fn$
  select cost from public.credit_prices where key = 'relist_' || p_size::text
$fn$;

grant execute on function public.relist_price(card_size)   to anon, authenticated;
grant execute on function public.default_max_leads(card_size) to anon, authenticated;
