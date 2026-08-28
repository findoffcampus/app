-- ============================================================================
-- Buying / selling pipeline — ONE query, so every answer is visible at once.
--
-- The Supabase SQL editor only renders the result of the LAST statement, so a
-- file of separate SELECTs silently hides everything above the final one. This
-- is deliberately a single UNION for that reason.
--
-- Read only. Nothing here writes.
--
-- The result column is `item`, not `check`: CHECK is a reserved word in
-- Postgres and using it as a bare alias is a syntax error.
-- ============================================================================

with checks as (

  -- 1. THE DECISIVE ONE ------------------------------------------------------
  -- 0017's record_lead returns (counted, total_leads, at_ceiling) and no
  -- contact. 0020's adds whatsapp / seller_name / title, which is what the
  -- Message button reads. If this says PROBLEM, every buyer is told the seller
  -- has no number no matter what any seller saved.
  select 1 as ord,
         'record_lead returns a contact' as item,
         case when exists (
                select 1 from pg_proc p
                  join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'record_lead'
                   and pg_get_function_result(p.oid) like '%whatsapp%')
              then 'ok'
              else 'PROBLEM -> apply 0020_lead_contact.sql'
         end as status,
         coalesce((select pg_get_function_result(p.oid)
                     from pg_proc p
                     join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'public' and p.proname = 'record_lead'
                    limit 1), 'function missing entirely') as detail

  -- 2. Sellers who cannot be reached ----------------------------------------
  union all
  select 2,
         'sellers with listings but no number',
         case when count(*) = 0 then 'ok' else count(*) || ' unreachable' end::text,
         coalesce(string_agg(display_name, ', '), 'none')
    from (
      select pr.display_name
        from public.profiles pr
        join public.listings l on l.seller_id = pr.id
       where pr.whatsapp is null
       group by pr.id, pr.display_name
    ) x

  -- 3. Numbers stored in a shape wa.me accepts -------------------------------
  union all
  select 3,
         'stored numbers are valid',
         case when count(*) filter (where whatsapp !~ '^234[0-9]{10}$') = 0
              then 'ok' else count(*) filter (where whatsapp !~ '^234[0-9]{10}$')
                              || ' wrong shape' end::text,
         coalesce(string_agg(display_name || '=' || whatsapp, ', '), 'no numbers saved yet')
    from public.profiles
   where whatsapp is not null

  -- 4. Does lead_count agree with the leads table? ---------------------------
  union all
  select 4,
         'lead_count matches leads rows',
         case when count(*) = 0 then 'ok' else count(*) || ' drifted' end::text,
         coalesce(string_agg(title, ', '), 'all counters agree')
    from (
      select l.title
        from public.listings l
        left join public.leads le on le.listing_id = l.id
       group by l.id, l.title, l.lead_count
      having l.lead_count <> count(le.user_id)
    ) d

  -- 5. Migrations this update depends on -------------------------------------
  union all
  select 5, 'app_links (0022)',
         case when to_regclass('public.app_links') is null then 'MISSING' else 'ok' end, ''::text
  union all
  select 6, 'partners (0013)',
         case when to_regclass('public.partners') is null then 'MISSING' else 'ok' end, ''::text
  union all
  select 7, 'media_purge_queue (0014)',
         case when to_regclass('public.media_purge_queue') is null then 'MISSING' else 'ok' end, ''::text
  union all
  select 8, 'anon cannot read whatsapp (0021)',
         case when has_column_privilege('anon', 'public.profiles', 'whatsapp', 'SELECT')
              then 'EXPOSED -> apply 0021' else 'ok' end, ''::text

  -- 6. Live totals, for context ----------------------------------------------
  union all
  select 9, 'live listings / sellers / leads',
         (select count(*)::text from public.listings
           where status = 'available' and feed_until > now())
         || ' / ' || (select count(distinct seller_id)::text from public.listings)
         || ' / ' || (select count(*)::text from public.leads),
         ''::text
)
select item, status, detail from checks order by ord;
