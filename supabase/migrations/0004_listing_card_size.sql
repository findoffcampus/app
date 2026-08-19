-- ============================================================================
-- 0004 — the seller chooses the card
--
-- Card size stops being a property of a listing's POSITION in the feed and
-- becomes a property of the listing itself, because the seller now picks it and
-- pays for it.
--
-- The layout stays stable either way: a listing's size is fixed at upload and
-- never changes, so the grid still never reflows under a scrolling finger. What
-- changes is that the mix is now driven by what sellers bought rather than by a
-- repeating pattern.
-- ============================================================================

create type card_size as enum ('short', 'medium', 'tall', 'featured');

alter table public.listings
  add column card_size card_size not null default 'medium';

-- The poster and the animated sprite are cut on the device and stored beside
-- the video. Recorded as flags rather than URLs for the same reason media_id is
-- not a URL: the host must stay swappable without a data migration.
alter table public.listings
  add column has_poster boolean not null default false,
  add column has_sprite boolean not null default false,
  add column sprite_frames smallint not null default 0;

-- Feed ordering reads card_size on every page, so it belongs in the index that
-- already serves the feed.
drop index if exists listings_feed_idx;
create index listings_feed_idx
  on public.listings (status, created_at desc)
  include (card_size, bumped_until)
  where status = 'available';

-- The insert policy is unchanged in substance, but a seller must not be able to
-- claim a card they did not pay for. The check that credits were actually spent
-- lives in spend_credits(); this only stops a null slipping through.
comment on column public.listings.card_size is
  'Chosen and paid for at upload. Costs live in credit_prices as listing_<size>.';
