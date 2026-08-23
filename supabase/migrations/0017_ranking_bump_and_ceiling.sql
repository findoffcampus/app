-- ============================================================================
-- 0017 — a bump is a thumb on the scale, not a pin to the top
--
-- 0015 gave bumped listings their own tier above everything else, which pinned
-- them to the top of the feed. The owner's instinct was that a bump should
-- instead be favoured BY the ranking, within its category, and that is right for
-- three reasons:
--
--   * A pinned block is an ad break. Users learn its shape within a day and
--     start scrolling past the first two cards without looking, which is worth
--     less to the person who paid than a good position would have been.
--
--   * A pin ignores relevance. A bumped mattress pinned above a search for
--     laptops helps nobody, and it teaches buyers that the top of the feed is
--     not worth reading.
--
--   * Pinning is winner-takes-all. Two bumps in the same hour means one of them
--     is second and effectively unbumped, whereas a multiplier gives both a real
--     lift wherever they each belong.
--
-- So bumping multiplies the ranking score. A bumped listing still has to clear
-- the exploration floor and still obeys the per-seller diversity cap, which
-- keeps the standing rule intact: promotion sits ON TOP of the guarantee that
-- everyone gets seen, never in place of it.
--
-- THE LEAD CEILING ALSO FILTERS HERE
--
-- A listing that has taken its fill of leads leaves the feed. Nobody sells one
-- mattress to forty people, and past that point the impressions do more good on
-- somebody else's listing — the same supply-side argument as the floor itself.
-- ============================================================================

alter table public.platform_config
  add column if not exists bump_multiplier numeric not null default 2.5
    check (bump_multiplier >= 1 and bump_multiplier <= 10);

comment on column public.platform_config.bump_multiplier is
  'How much a live bump multiplies ranking score. Tunable without a deploy.';

-- 0015 created feed_page returning one set of columns; this version adds
-- `is_bumped`. `create or replace` cannot change a function's return type —
-- Postgres raises "cannot change return type of existing function" — so the old
-- one has to go first. Dropping by full argument signature so this cannot
-- accidentally remove some other overload.
drop function if exists public.feed_page(integer, integer, text);

create function public.feed_page(
  p_limit    integer default 24,
  p_offset   integer default 0,
  p_category text    default null
)
returns table (
  id uuid, seller_id uuid, category text, title text, price integer,
  price_unit price_unit, condition listing_condition, area text,
  media_provider text, media_id text, card_size card_size,
  view_count integer, lead_count integer, like_count integer,
  created_at timestamptz, tier integer, score double precision, is_bumped boolean
)
language sql
stable
set search_path = public
as $fn$
  with cfg as (
    select exploration_floor, seller_diversity_cap, bump_multiplier
      from public.platform_config where platform_config.id
  ),
  base as (
    select l.*,
           (l.bumped_until is not null and l.bumped_until > now()) as bumped,
           public.wilson_lower_bound(l.lead_count::bigint, l.view_count::bigint) as quality,
           exp(-(extract(epoch from (now() - l.created_at)) / 86400.0) / 3.0) as freshness
      from public.listings l
     where l.status = 'available'
       and l.feed_until > now()
       -- Taken its fill of demand. Still visible to its owner, still relistable,
       -- just no longer spending impressions it cannot convert.
       and l.lead_count < coalesce(l.max_leads, public.default_max_leads(l.card_size))
       and (p_category is null or l.category = p_category)
  ),
  tiered as (
    select b.*,
           -- Two tiers now, not three. The floor is the only thing that
           -- overrides ranking, because it is the only thing that has to.
           case when b.view_count < (select exploration_floor from cfg) then 0 else 1 end as tier,
           b.quality * b.freshness
             * case when b.bumped then (select bump_multiplier from cfg) else 1 end
             as rank_score
      from base b
  ),
  capped as (
    select t.*,
           row_number() over (
             partition by t.seller_id
             order by t.tier, t.rank_score desc, t.created_at desc
           ) as seller_rank
      from tiered t
  )
  select c.id, c.seller_id, c.category, c.title, c.price,
         c.price_unit, c.condition, c.area,
         c.media_provider, c.media_id, c.card_size,
         c.view_count, c.lead_count, c.like_count,
         c.created_at, c.tier, c.rank_score, c.bumped
    from capped c
   order by
     (c.seller_rank > (select seller_diversity_cap from cfg)) asc,
     c.tier asc,
     case when c.tier = 0 then c.view_count end asc nulls last,
     c.rank_score desc,
     c.created_at desc
   limit greatest(coalesce(p_limit, 24), 1)
  offset greatest(coalesce(p_offset, 0), 0)
$fn$;

grant execute on function public.feed_page(integer, integer, text) to anon, authenticated;

-- ------------------------------------------------------- lead recording ----

-- Leads are the money signal and now also a budget, so recording one has to be
-- one atomic step that cannot double-count. The primary key on `leads` already
-- deduplicates per (user, listing); this makes the counter agree with it rather
-- than being incremented separately by whoever remembers to.
create or replace function public.record_lead(p_listing_id uuid)
-- The OUT column is deliberately NOT called `lead_count`. In plpgsql a
-- RETURNS TABLE column is a variable in scope, so `set lead_count = lead_count
-- + 1` below would be an ambiguous reference between the variable and the
-- column — Postgres refuses to guess, and rightly.
returns table (counted boolean, total_leads integer, at_ceiling boolean)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_new boolean := false;
  v_count integer;
  v_max integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in to contact a seller' using errcode = 'insufficient_privilege';
  end if;

  insert into public.leads (user_id, listing_id)
  values (auth.uid(), p_listing_id)
  on conflict do nothing;

  v_new := found;

  if v_new then
    update public.listings l
       set lead_count = l.lead_count + 1
     where l.id = p_listing_id
    returning l.lead_count,
              coalesce(l.max_leads, public.default_max_leads(l.card_size))
      into v_count, v_max;
  else
    select l.lead_count,
           coalesce(l.max_leads, public.default_max_leads(l.card_size))
      into v_count, v_max
      from public.listings l where l.id = p_listing_id;
  end if;

  return query select v_new, v_count, (v_count >= v_max);
end;
$fn$;

grant execute on function public.record_lead(uuid) to authenticated;
