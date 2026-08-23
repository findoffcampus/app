-- ============================================================================
-- 0015 — feed ranking
--
-- This is a COMMERCE feed, not an entertainment feed, and the difference
-- decides every trade-off below. An entertainment feed maximises time on app.
-- Here, someone still scrolling has not yet found what they came for — the
-- metric that matters is time from opening the app to contacting a seller.
--
-- THE EXPLORATION FLOOR IS THE LOAD-BEARING PART
--
-- Every listing is guaranteed a block of impressions before ranking is allowed
-- to have an opinion about it. Not a nicety: in a campus-sized market a feed
-- that concentrates views on a handful of sellers starves everyone else, they
-- stop posting, and supply collapses. Supply is the scarce thing here, not
-- demand, so the floor comes first and everything else sorts what is left.
--
-- Inside the floor, ordering is fewest-impressions-first. That makes "everyone
-- gets seen" an actual property of the query rather than something we hope
-- emerges from randomness.
--
-- RANK ON LEADS, NOT LIKES
--
-- A like is weak evidence in a marketplace — it costs nothing and means "nice".
-- A lead is somebody tapping through to WhatsApp to ask about the item, which
-- is the entire point of the platform. So quality is leads per impression.
--
-- WILSON, NOT A RAW RATIO
--
-- A listing seen twice with one lead has a raw rate of 50% and should not
-- outrank one seen 300 times with 60 leads. The Wilson lower bound asks "given
-- this evidence, what rate can we be confident of" and answers ~2% for the
-- first and ~15% for the second. It is the standard fix and it is one
-- expression, so there is no reason to ship the naive ratio and regret it.
--
-- BUMPS SIT ON TOP OF THE FLOOR, NEVER INSTEAD OF IT
--
-- Paid promotion that replaced the floor would read as extortion — pay or be
-- invisible — and the sellers who cannot pay are exactly the supply we cannot
-- afford to lose. A bump buys a better position among listings that have all
-- already been seen.
-- ============================================================================

-- Wilson score lower bound at ~95% confidence.
create or replace function public.wilson_lower_bound(p_successes bigint, p_trials bigint)
returns double precision
language sql
immutable
as $fn$
  select case
    when coalesce(p_trials, 0) <= 0 then 0.0
    else (
      with v as (
        select 1.96::double precision as z,
               p_successes::double precision / p_trials::double precision as p,
               p_trials::double precision as n
      )
      select greatest(
        0.0,
        (p + z*z/(2*n) - z * sqrt((p*(1-p) + z*z/(4*n)) / n)) / (1 + z*z/n)
      ) from v
    )
  end
$fn$;

-- ----------------------------------------------------------------- feed ----

create or replace function public.feed_page(
  p_limit    integer default 24,
  p_offset   integer default 0,
  p_category text    default null
)
returns table (
  id uuid, seller_id uuid, category text, title text, price integer,
  price_unit price_unit, condition listing_condition, area text,
  media_provider text, media_id text, card_size card_size,
  view_count integer, lead_count integer, like_count integer,
  created_at timestamptz, tier integer, score double precision
)
language sql
stable
set search_path = public
as $fn$
  with cfg as (
    select exploration_floor, seller_diversity_cap from public.platform_config where platform_config.id
  ),
  base as (
    select l.*,
           (l.bumped_until is not null and l.bumped_until > now()) as is_bumped,
           public.wilson_lower_bound(l.lead_count::bigint, l.view_count::bigint) as quality,
           -- Half-life of about three days. Listings only live a week in the
           -- feed, so a slower decay would never actually bite.
           exp(
             -(extract(epoch from (now() - l.created_at)) / 86400.0) / 3.0
           ) as freshness
      from public.listings l
     where l.status = 'available'
       -- feed_until, not expires_at: 0014 splits the two, and a listing in its
       -- relist grace window is still stored but must not still be in the feed.
       and l.feed_until > now()
       and (p_category is null or l.category = p_category)
  ),
  tiered as (
    select b.*,
           case
             when b.is_bumped then 0
             when b.view_count < (select exploration_floor from cfg) then 1
             else 2
           end as tier,
           b.quality * b.freshness as rank_score
      from base b
  ),
  -- One prolific seller must not eat the feed. Their extra listings are not
  -- removed, they are pushed into a lower tier so they appear after everybody
  -- else's rather than instead of it.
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
         c.created_at,
         c.tier,
         c.rank_score
    from capped c
   order by
     (c.seller_rank > (select seller_diversity_cap from cfg)) asc,
     c.tier asc,
     -- Inside the exploration floor: least-seen first, so the guarantee is a
     -- property of the ordering rather than a hope.
     case when c.tier = 1 then c.view_count end asc nulls last,
     c.rank_score desc,
     c.created_at desc
   limit greatest(coalesce(p_limit, 24), 1)
  offset greatest(coalesce(p_offset, 0), 0)
$fn$;

grant execute on function public.wilson_lower_bound(bigint, bigint) to anon, authenticated;
grant execute on function public.feed_page(integer, integer, text)  to anon, authenticated;

-- Ranking touches every available row on every page, so it needs the covering
-- index rather than a sequential scan once there are real volumes.
create index if not exists listings_rank_idx
  on public.listings (status, feed_until, view_count)
  where status = 'available';
