-- ============================================================================
-- 0019 — feed_page returns everything a card needs
--
-- 0017's feed_page ranked correctly but returned a subset of columns: no seller
-- name, no poster flag, no description or specs. The feed cannot render from
-- that — a card shows who is selling, and the lightbox shows the spec table —
-- so the client would have had to fetch the ranking and then fetch the rows
-- again to fill them in. Two round trips to answer one question, on the
-- connections these users actually have.
--
-- So the function now returns the same shape the client already maps in
-- `fromRow`, plus the ranking fields. One call, one page, already ordered.
--
-- WHY THE SELLER JOIN LIVES HERE
--
-- PostgREST finds more than one path from `listings` to `profiles` (directly
-- via seller_id, and again through credit_ledger) and refuses to guess, which
-- is why the REST query had to name the constraint. In SQL the join is explicit
-- and that ambiguity cannot arise.
--
-- The return type changes again, so the old one is dropped first: `create or
-- replace` cannot change a function's return type.
-- ============================================================================

drop function if exists public.feed_page(integer, integer, text);

create function public.feed_page(
  p_limit    integer default 24,
  p_offset   integer default 0,
  p_category text    default null
)
returns table (
  id uuid,
  seller_id uuid,
  seller_name text,
  seller_verified boolean,
  category text,
  title text,
  price integer,
  price_unit price_unit,
  condition listing_condition,
  area text,
  tags text[],
  media_provider text,
  media_id text,
  has_poster boolean,
  card_size card_size,
  status listing_status,
  description text,
  specs jsonb,
  specs_reviewed boolean,
  view_count integer,
  lead_count integer,
  like_count integer,
  max_leads integer,
  bumped_until timestamptz,
  created_at timestamptz,
  expires_at timestamptz,
  feed_until timestamptz,
  tier integer,
  score double precision,
  is_bumped boolean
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
       and l.lead_count < coalesce(l.max_leads, public.default_max_leads(l.card_size))
       and (p_category is null or l.category = p_category)
  ),
  tiered as (
    select b.*,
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
  select c.id,
         c.seller_id,
         p.display_name,
         p.verified,
         c.category,
         c.title,
         c.price,
         c.price_unit,
         c.condition,
         c.area,
         c.tags,
         c.media_provider,
         c.media_id,
         c.has_poster,
         c.card_size,
         c.status,
         c.description,
         c.specs,
         c.specs_reviewed,
         c.view_count,
         c.lead_count,
         c.like_count,
         coalesce(c.max_leads, public.default_max_leads(c.card_size)),
         c.bumped_until,
         c.created_at,
         c.expires_at,
         c.feed_until,
         c.tier,
         c.rank_score,
         c.bumped
    from capped c
    join public.profiles p on p.id = c.seller_id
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
