-- ============================================================================
-- 0005 — somewhere for the poster and the sprite
--
-- Bunny Stream hosts video, not arbitrary images, and it cannot resize the one
-- thumbnail it does produce (35 KB at source resolution, the only size on
-- offer). We cut our own on the device instead — measured at 7–11 KB for a
-- poster and 32 KB for a ten-frame sprite — so they need a home.
--
-- Supabase Storage, because it is already provisioned, already speaks the same
-- auth, and these files are tiny. Video stays on Bunny where bandwidth is cheap.
--
-- Path layout:  {user_id}/{video_id}/poster.webp
--               {user_id}/{video_id}/sprite.webp
--
-- The first segment being the owner's id is what makes ownership checkable in
-- a policy without a second table.
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'listing-media',
  'listing-media',
  true,                                   -- posters are public; so is the feed
  262144,                                 -- 256 KB: a poster is ~10 KB, a sprite ~32 KB
  array['image/webp', 'image/jpeg']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- --------------------------------------------------------------- policies --

-- Anyone may read. These images ARE the feed; there is nothing private in a
-- poster for a listing that is already public.
drop policy if exists "listing media is public" on storage.objects;
create policy "listing media is public"
  on storage.objects for select
  using (bucket_id = 'listing-media');

-- Only a signed-in student may write, and only inside their own folder. The
-- size and mime limits above are enforced by storage itself, so a hostile
-- client cannot use this bucket as free file hosting.
drop policy if exists "students write their own listing media" on storage.objects;
create policy "students write their own listing media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'listing-media'
    and (storage.foldername(name))[1] = auth.uid()::text
    and public.is_student()
  );

drop policy if exists "sellers replace their own listing media" on storage.objects;
create policy "sellers replace their own listing media"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'listing-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "sellers delete their own listing media" on storage.objects;
create policy "sellers delete their own listing media"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'listing-media'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
