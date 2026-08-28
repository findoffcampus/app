-- ============================================================================
-- 0023 — "buyers tried to reach you"
--
-- Seven sellers currently have live listings and no WhatsApp number. Every
-- buyer who taps Message on their listings hits a dead end, the lead is still
-- recorded, and the seller has no idea any of it is happening. They are being
-- charged credits for a listing that cannot convert.
--
-- Telling them "add your number" is weak. Telling them "nine people tried to
-- reach you this week" is the same request with the evidence attached, and it
-- is the difference between a notice people scroll past and one they act on.
--
-- WHY THIS HAS TO BE SECURITY DEFINER
--
-- A seller cannot count the leads on their own listings. The `leads` policies
-- are "buyers see their own leads" and an admin policy — there is deliberately
-- no seller-side read, because the rows contain WHO enquired, and a seller does
-- not need a list of the buyers who looked at their mattress.
--
-- So this returns a COUNT and nothing else. No buyer identities, no timestamps
-- per row, nothing that turns a nudge into a way of profiling the people who
-- tapped Message. The count is the smallest thing that makes the point.
-- ============================================================================

create or replace function public.my_seller_status()
returns table (
  has_contact    boolean,
  live_listings  integer,
  total_listings integer,
  missed_leads   integer,
  recent_missed  integer
)
language sql
stable
security definer
set search_path = public
as $fn$
  select
    (select p.whatsapp is not null from public.profiles p where p.id = auth.uid()),

    (select count(*)::integer from public.listings l
      where l.seller_id = auth.uid()
        and l.status = 'available' and l.feed_until > now()),

    (select count(*)::integer from public.listings l where l.seller_id = auth.uid()),

    -- Every lead on this seller's listings. Only ever SHOWN while they have no
    -- number, in which case all of them were dead ends.
    (select count(*)::integer
       from public.leads le
       join public.listings l on l.id = le.listing_id
      where l.seller_id = auth.uid()),

    (select count(*)::integer
       from public.leads le
       join public.listings l on l.id = le.listing_id
      where l.seller_id = auth.uid()
        and le.created_at > now() - interval '7 days')
  where auth.uid() is not null
$fn$;

grant execute on function public.my_seller_status() to authenticated;
