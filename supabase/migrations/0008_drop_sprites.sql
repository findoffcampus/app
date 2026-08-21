-- ============================================================================
-- 0008 — the sprite sheet goes away
--
-- Tiles used to animate a thirty-frame sprite: one wide image, stepped through
-- with CSS to imply motion. It was a reasonable idea and the measurements
-- killed it — 38 KB per listing, 230 KB for a screen of six, all of it spent on
-- an impression of the video that could never become the video.
--
-- The first HLS segment of the real clip is 103 KB at 240p and covers four
-- seconds, so warming the two clips a user is most likely to open costs less
-- than six sprites did and delivers actual playback. The grid does that now
-- (app/js/feed/warm.js), and nothing reads these columns any more.
--
-- Safe to re-run.
-- ============================================================================

alter table public.listings
  drop column if exists has_sprite,
  drop column if exists sprite_frames;

-- The bucket limit was sized for a poster plus a sprite. A cover frame alone
-- measures 2.7–7.4 KB across the live listings, so 64 KB is generous and now
-- rejects anything that is plainly not one of our own cuts.
update storage.buckets
   set file_size_limit = 65536
 where id = 'listing-media';
