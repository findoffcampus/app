-- ============================================================================
-- 0021 — stop anonymous clients reading phone numbers
--
-- 0011 narrowed `profiles` to a column grant and included `whatsapp` in it:
--
--   grant select (id, display_name, role, verified, whatsapp, created_at,
--                 referral_code) on public.profiles to anon, authenticated;
--
-- That was reasonable when the client had to read the number to build the
-- wa.me link. It is not reasonable now, and it is dangerous the moment sellers
-- actually start filling it in — because the anon key is public, so
--
--   GET /rest/v1/profiles?select=display_name,whatsapp
--
-- returns every student's phone number to anybody who types it. One request,
-- no account, no rate limit worth the name. For a campus app whose users are
-- mostly young women and men selling from their hostel rooms, that is the
-- incident that ends it.
--
-- Nothing needs the column any more: `record_lead` (0020) hands the number back
-- as part of recording a lead, so disclosure is tied to an attributable,
-- deduplicated, ceiling-limited event.
--
-- `authenticated` KEEPS the grant, deliberately and temporarily: `auth.js`
-- selects the signed-in user's own profile with that column named, and pulling
-- it out is a change to the auth path that should not be made hours before a
-- pitch. The exposure drops from "anyone with the public key" to "anyone with a
-- Google account", which is a very large reduction for a one-line change.
--
-- FOLLOW-UP, once there is time: revoke from `authenticated` too, drop the
-- column from PROFILE_COLUMNS in auth.js, and serve the owner's own number from
-- a security-definer `my_contact()`.
-- ============================================================================

revoke select (whatsapp) on public.profiles from anon;

-- Re-stating the rest so the intended anonymous surface is visible in one place
-- rather than having to be reconstructed from two migrations.
grant select (id, display_name, role, verified, created_at, referral_code)
  on public.profiles to anon;

comment on column public.profiles.whatsapp is
  'Seller contact. NOT readable by anon — disclosed only through record_lead(), '
  'so a number cannot be obtained without leaving a lead record.';
