-- ============================================================================
-- SAMPLE CHALLENGES — the shape, not the content.
--
-- Nothing in the app hardcodes a challenge. The services screen renders
-- whatever rows exist here, so this file is really a specification of what the
-- admin panel (or a Python script writing JSON) has to produce.
--
-- Two kinds, and they earn coins in completely different ways:
--
--   poll   flat `coin_award` to everyone who backed the winner, paid only when
--          an admin calls resolve_poll(). Backing a loser pays nothing.
--   cbt    `coin_award` is the prize for 100%, scaled by what you actually
--          scored: coin_award 100 means 10% of the paper is 10 coins.
--
-- Run against a development project. Safe to re-run: keyed on `slug`.
-- ============================================================================

begin;

-- ---------------------------------------------------------------- POLL ----
-- A live election. `resolution = 'declared'` because the winner is decided by
-- the actual campus vote, not by who is most popular inside this app — an
-- admin enters the real result afterwards and the payout follows from that.

insert into public.challenges
  (kind, slug, title, subtitle, opens_at, closes_at, resolution, coin_award)
values
  ('poll', 'su-president-2026',
   'Who wins SU President?',
   'Back your candidate before voting closes',
   now(), now() + interval '3 days',
   'declared', 250)
on conflict (slug) do update
  set title = excluded.title, subtitle = excluded.subtitle,
      closes_at = excluded.closes_at, coin_award = excluded.coin_award;

insert into public.poll_options (challenge_id, idx, label, subtitle)
select c.id, v.idx, v.label, v.subtitle
  from public.challenges c,
       (values (0, 'Ikuboy',   'Faculty of Science'),
               (1, 'Emmanuel', 'Faculty of Law')) as v(idx, label, subtitle)
 where c.slug = 'su-president-2026'
on conflict (challenge_id, idx) do update
  set label = excluded.label, subtitle = excluded.subtitle;

-- A popularity poll, for contrast. `resolution = 'votes'` — here the campus IS
-- the answer, so resolve_poll() picks the option with the most votes itself.
insert into public.challenges
  (kind, slug, title, subtitle, opens_at, closes_at, resolution, coin_award)
values
  ('poll', 'best-hall-2026',
   'Best hall on campus?',
   'Settle it once and for all',
   now(), now() + interval '5 days',
   'votes', 100)
on conflict (slug) do update set closes_at = excluded.closes_at;

insert into public.poll_options (challenge_id, idx, label, subtitle)
select c.id, v.idx, v.label, v.subtitle
  from public.challenges c,
       (values (0, 'Mozambique', 'Mozambique Hall'),
               (1, 'Angola',     'Angola Hall'),
               (2, 'Awo',        'Awolowo Hall'),
               (3, 'Fajuyi',     'Fajuyi Hall')) as v(idx, label, subtitle)
 where c.slug = 'best-hall-2026'
on conflict (challenge_id, idx) do update set label = excluded.label;

-- ----------------------------------------------------------------- CBT ----
-- `entry_code` is the code of the day, announced through the owner's channels.
-- It is never sent to a browser — start_attempt() compares it in the database.

insert into public.challenges
  (kind, slug, title, subtitle, opens_at, closes_at,
   entry_code, duration_mins, coin_award)
values
  ('cbt', 'gst101-daily',
   'GST 101 Challenge',
   'Use of English & Library',
   now(), now() + interval '1 day',
   'OAU2026', 10, 100)
on conflict (slug) do update
  set entry_code = excluded.entry_code, closes_at = excluded.closes_at,
      duration_mins = excluded.duration_mins, coin_award = excluded.coin_award;

-- Options are a JSON array of strings. `correct_index` is zero-based and is the
-- one column no client role can select.
insert into public.challenge_questions
  (challenge_id, idx, prompt, options, correct_index, explanation)
select c.id, q.idx, q.prompt, q.options::jsonb, q.correct_index, q.explanation
  from public.challenges c,
       (values
         (0, 'Which of these is a complete sentence?',
             '["Running down the road","The library opens at eight","Because he was late","After the lecture ended"]',
             1, 'A complete sentence needs a subject and a finite verb.'),
         (1, 'The plural of "criterion" is:',
             '["criterions","criteria","criterias","criterion"]',
             1, '"Criterion" is Greek in origin; its plural is "criteria".'),
         (2, 'A catalogue in a library is used to:',
             '["Borrow books","Locate materials","Pay fines","Reserve seats"]',
             1, 'The catalogue is the finding aid for the collection.'),
         (3, 'Choose the correctly punctuated sentence.',
             '["Its raining, so we stayed.","It''s raining so we stayed.","It''s raining, so we stayed.","Its'' raining, so we stayed."]',
             2, '"It''s" is the contraction of "it is", and a comma precedes the coordinating conjunction.'),
         (4, 'The word "ubiquitous" most nearly means:',
             '["Rare","Everywhere","Ancient","Hidden"]',
             1, 'Ubiquitous means present everywhere at once.')
       ) as q(idx, prompt, options, correct_index, explanation)
 where c.slug = 'gst101-daily'
on conflict (challenge_id, idx) do update
  set prompt = excluded.prompt, options = excluded.options,
      correct_index = excluded.correct_index, explanation = excluded.explanation;

commit;

-- ============================================================================
-- The same thing as JSON, for a Python uploader. One object per challenge:
--
-- {
--   "kind": "cbt",                      // "cbt" | "poll"
--   "slug": "gst101-daily",             // unique; re-uploading updates
--   "title": "GST 101 Challenge",
--   "subtitle": "Use of English & Library",
--   "opens_at": "2026-08-21T06:00:00Z",
--   "closes_at": "2026-08-22T06:00:00Z",
--   "coin_award": 100,                  // cbt: prize at 100%. poll: flat.
--
--   // cbt only
--   "entry_code": "OAU2026",
--   "duration_mins": 10,
--   "questions": [
--     { "prompt": "...", "options": ["a","b","c","d"],
--       "correct_index": 1, "explanation": "..." }
--   ],
--
--   // poll only
--   "resolution": "declared",           // "declared" | "votes"
--   "options": [
--     { "label": "Ikuboy", "subtitle": "Faculty of Science", "image_url": null }
--   ]
-- }
--
-- Upload with the SERVICE ROLE key, never the anon key — writing challenges
-- requires the admin role, and the answer key must never travel through a
-- browser. Declare a poll's winner afterwards with:
--
--     select public.resolve_poll('<challenge uuid>', '<winning option uuid>');
--
-- for a 'declared' poll, or with the winner argument omitted for a 'votes' one.
-- ============================================================================
