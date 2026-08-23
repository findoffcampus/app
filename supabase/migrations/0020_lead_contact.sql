-- ============================================================================
-- 0020 — recording a lead hands back the contact
--
-- THE PHONE NUMBER IS NOT IN THE FEED PAYLOAD, AND MUST NOT BE.
--
-- The obvious implementation is to return `profiles.whatsapp` alongside every
-- listing so the button can build a wa.me link with no extra call. That ships
-- every seller's phone number to every browser that loads the feed — and the
-- anon key is public, so "every browser" includes a script. A campus
-- marketplace that leaks a hundred students' phone numbers to anyone who asks
-- is one screenshot away from being the story about the app.
--
-- So the number is disclosed at exactly one moment: when a lead is recorded.
-- Harvesting numbers then requires generating leads, which is rate-limited by
-- the lead ceiling, deduplicated per user, attributable, and visible in the
-- admin panel. Disclosure and the audit trail are the same event.
--
-- SIGN-IN IS THE GATE, AND IT IS THE HONEST ONE.
--
-- Anonymous leads cannot be deduplicated — there is no identity to deduplicate
-- against — so "unique leads" would be a number we made up. Requiring an
-- account to contact a seller is the only version of that metric that means
-- anything, and it asks for the sign-up at the moment the user has an actual
-- reason to want one. Browsing, searching and the calculators stay open.
-- ============================================================================

drop function if exists public.record_lead(uuid);

create function public.record_lead(p_listing_id uuid)
returns table (
  counted boolean,
  total_leads integer,
  at_ceiling boolean,
  whatsapp text,
  seller_name text,
  title text
)
language plpgsql
security definer
set search_path = public
as $fn$
declare
  v_new   boolean := false;
  v_count integer;
  v_max   integer;
  v_row   public.listings;
  v_prof  public.profiles;
begin
  if auth.uid() is null then
    raise exception 'Sign in to contact a seller' using errcode = 'insufficient_privilege';
  end if;

  select * into v_row from public.listings where id = p_listing_id;
  if not found then
    raise exception 'Listing not found' using errcode = 'no_data_found';
  end if;

  select * into v_prof from public.profiles where id = v_row.seller_id;

  v_max := coalesce(v_row.max_leads, public.default_max_leads(v_row.card_size));

  -- Already contacted this seller about this item: hand the number back without
  -- counting it twice. Someone reopening a chat is not a second lead, and the
  -- seller should not be charged one.
  if exists (
    select 1 from public.leads
     where user_id = auth.uid() and listing_id = p_listing_id
  ) then
    return query
      select false, v_row.lead_count, (v_row.lead_count >= v_max),
             v_prof.whatsapp, v_prof.display_name, v_row.title;
    return;
  end if;

  -- A listing at its ceiling has taken all the demand it can use. New enquiries
  -- are refused rather than silently counted, so the seller is not fielding
  -- messages about something they have effectively finished selling.
  if v_row.lead_count >= v_max then
    raise exception 'This listing has had all the enquiries it can take'
      using errcode = 'check_violation';
  end if;

  insert into public.leads (user_id, listing_id)
  values (auth.uid(), p_listing_id)
  on conflict do nothing;

  v_new := found;

  update public.listings l
     set lead_count = l.lead_count + 1
   where l.id = p_listing_id
  returning l.lead_count into v_count;

  return query
    select v_new, v_count, (v_count >= v_max),
           v_prof.whatsapp, v_prof.display_name, v_row.title;
end;
$fn$;

grant execute on function public.record_lead(uuid) to authenticated;
