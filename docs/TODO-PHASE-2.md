# Phase 2 — partners, algorithm, categories, lifecycle

Working list from the owner's brief. Items are ordered so that anything blocking
the Monday pitch comes first, and so that schema changes land before the screens
that depend on them.

Legend: `[x]` done · `[~]` in progress · `[ ]` not started · `[?]` needs the
owner's decision before I build it

---

## 0. Pitch-critical — do these first

- [x] **Shareable aggregate result.** Built as an **image, not a PDF**: the
      destination is a WhatsApp group, where an image previews inline and a PDF
      becomes an attachment nobody opens.
  - [x] `share-card.js` draws the result to a canvas (course, track, hero number,
        breakdown, cut-off history, chance band) — no DOM-screenshot library.
  - [x] Canvas height follows the content, clamped 940–1350 at 1080 wide, so a
        course with no cut-off history does not ship a third of an empty card.
  - [x] `navigator.canShare({ files })` first, falling back to a download.
        Dismissing the share sheet is treated as cancelled, not as an error.
  - [x] Branding and host baked into the image — the friend who sees it in the
        group chat is the whole point.
  - [x] No name on the card. There is no name field on the calculator and this
        must not become the reason to add one.
  - [x] The image shows the same number the screen shows, including when that
        number is the slider's hypothetical rather than a real score.

- [x] **Search suggestions shift the page down.** Cause found: `showStatus()` in
      `grid.js` inserted a `<p class="search-status">` via `root.before()`, which
      put it in the same column flex as the chips and the feed — so every
      keystroke that changed the result count pushed the whole feed down or let
      it snap back. Fixed by moving the count into a reserved slot inside the
      search bar (`#qcount`), where the space is already held open. Verified by
      measurement, not by eye: grid top stays at 157px and chips at 104px across
      empty → typing → no-match → cleared.

---

## 0b. Schema landed, NOT YET RUN

Migrations `0012`–`0015` are written but **have never been executed** — there is
no Postgres, Docker or Supabase CLI on this machine, so they are unverified SQL.
They must be applied and the errors worked through before anything above them is
trusted. Do not treat the functions below as existing until then.

- [x] `0012_categories.sql` — enum → text, `categories` table, `ensure_category`,
      a BEFORE INSERT trigger that normalises on write (listings are inserted
      directly by the client, so this cannot live in the app), `top_categories`,
      `suggest_categories`, RLS.
- [x] `0013_partners_and_config.sql` — `platform_config` (auto-approve, feed
      tuning) and `partners` with least-shown-first rotation.
- [x] `0014_listing_lifecycle.sql` — `feed_until` / `expires_at` split, purge
      queue, `sweep_listings(dry_run)`, `relist_listing`, `mark_sold`.
- [x] `0015_feed_ranking.sql` — `wilson_lower_bound`, `feed_page` with the
      exploration floor, recency decay and the per-seller diversity cap.
- [ ] **Apply them and fix what breaks.**

Two bugs already found and fixed while writing them, both of which would have
been silent in production:

- The purge queue's `unique (media_id, purged_at)` did not dedupe at all —
  Postgres treats NULLs as distinct, so the same video could be queued
  endlessly. Now a partial unique index on the pending rows.
- `sweep_listings` marked listings purged at the moment it queued them, so a
  worker failure would leave us paying to store videos the database believed
  were deleted, with nothing to retry. The worker now confirms via
  `confirm_purge` / `fail_purge`.

A third was a mistake of mine against the existing schema: `relist_listing`
called `spend_credits` with the wrong signature and invented card-size pricing,
when `0002` already prices `relist` at a flat 2 credits precisely because the
video is still encoded. Corrected to use the existing price key.

---

## 0c. Decisions taken this round

- **Relisting costs MORE than posting**, not less. Owner's call, and the reason
  is the important part: cheap relisting lets a shop post one video, funnel
  students to its own store, and buy permanent ad space for pennies. Priced by
  card size at 1.5× the listing price (`0016`). Relisting smaller stays cheaper,
  so the honest case — a student whose mattress did not sell — is still affordable.
- **A bump is a multiplier, not a pin** (`0017`). Owner's instinct, and right: a
  pinned block becomes an ad break users learn to skip, it ignores relevance, and
  it is winner-takes-all when two people bump in the same hour.
- **Lead ceilings** (`0016`): 6 / 10 / 15 / 25 by card size. A listing leaves the
  feed once it has taken its fill, because nobody sells one mattress to forty
  people and those impressions do more good elsewhere. Admin can override per
  listing.

---

## 1. Admin panel — now genuinely needed

`admin/` exists but is empty (`admin/css`, `admin/js`, no files). Greenfield.
Same vanilla stack, same Onyx tokens, its own entry point.

Built at `admin/`, its own entry point — the app is a video feed a thousand
students load on bad connections and none of them should download the moderation
table.

- [x] Admin role enforced in **RLS**, not by a hidden route (`0018`). There was
      previously no admin policy on `listings` at all, so an admin could not see
      a paused or pending listing — the panel would have been blind.
- [x] **Listings**: filter by status, search title/seller, pause/restore, bump,
      set the lead ceiling, queue a video deletion. Views, leads-against-ceiling
      and lead rate are columns, because "nobody saw it" and "everybody saw it
      and nobody wanted it" need opposite responses.
- [x] **Pause is the default action; deleting a video asks first** and says what
      it destroys. Destructive buttons are outlined red, never filled.
- [x] **Cashouts**: queue with the account's actual coin balance beside each
      request, so a request larger than the balance — the signature of a scoring
      bug or an exploit — is obvious before anyone is paid. Marking paid goes
      through the settlement function, never a balance write from the browser.
- [x] **Partners**: CRUD plus video upload through the same Edge Function path a
      seller's video takes, so the Bunny key never reaches the browser.
      Impression share is shown per partner.
- [x] **Media**: purge queue, failed attempts, and a **dry run** — a retention
      rule can be checked against real data before it deletes anyone's video.
- [x] **Settings**: `platform_config` as a form, each field explaining what it
      actually does.
- [ ] Category management (promote / merge / rename / block) — table and RLS
      exist, no UI yet.
- [ ] Credit and coin price editing.
- [ ] The first admin must be granted in SQL: policies require the caller to
      already be an admin, so the role cannot bootstrap itself.
      `update public.profiles set role = 'admin' where id = '<your uuid>';`

Bug found by rendering it: `.ad-gate` sets `display: grid`, which silently beats
the browser's `[hidden] { display: none }` — so hiding the sign-in gate after a
successful admin sign-in did nothing and it sat there underneath the panel.
`.ad-form` had the same flaw. Fixed with one forceful `[hidden]` rule.

---

## 2. Partner advertising — one rotating billboard, not a card each

Owner's own instinct, and it is the right one. Detail in my reply; decisions here.

- [ ] `partners` table: name, media_id, link, weight, active, starts_at, ends_at,
      impression_count, click_count.
- [ ] **One recurring slot** in the feed at a fixed cadence (first at ~position 7,
      then every ~12 cards). Partner videos rotate through that one slot.
- [ ] Slot is a **large card** so it has presence — partners get prominence in
      exchange for not getting permanence.
- [ ] **Labelled "Partner"** — an ad dressed as a student listing poisons the one
      thing this marketplace has, which is that everything in it is real.
- [ ] Per-partner impression counting, so the equal-share promise is auditable
      and each partner can be shown their own numbers.
- [ ] `[?]` A "Partners" page listing everyone — cheap to build, and it is the
      thing that defuses the jealousy problem.

---

## 3. Feed algorithm

Goal from the standing principles: **every seller must be seen**, and good posts
are rewarded. Not an engagement-maximising feed — this is commerce.

- [ ] **Exploration floor.** Every new listing gets a guaranteed allocation of
      impressions before ranking has any say. This is the part that keeps supply
      alive and it is not negotiable.
- [ ] **Rank on lead rate, not likes.** `lead_count / view_count` is the money
      signal; a like is weak evidence in a marketplace. Both columns already
      exist on `listings`.
- [ ] Recency decay, since listings expire in 14 days anyway.
- [ ] **Per-seller diversity cap** — no more than ~2 cards from one seller in any
      20, or one prolific seller eats the feed.
- [ ] Bump sits **on top of** the floor, never replacing it.
- [ ] Wilson lower bound (or similar) so a 1-view, 1-lead listing does not
      outrank a 200-view, 40-lead one.
- [ ] Log impressions properly — none of the above works without them.

---

## 4. Categories — dynamic, seller-defined, top-N surfaced

Currently `listing_category` is a **Postgres enum**, so custom categories need a
schema change. Sellers also cannot set a category at upload yet (`studio.js` has
a fixed chip list).

- [x] Migrate `listings.category` from enum to `text` + a `categories` table.
- [x] Studio: seller **types** a category with autocomplete against existing
      ones, showing how many live listings each already has — the number is the
      argument for picking it over inventing a synonym. "Use X as a new
      category" appears only when nothing matches, since offering it beside a
      good existing option causes the duplicate it exists to prevent.
- [x] Normalise on write, in SQL, via trigger.
- [x] Feed chips = `All` + top N over the last 14 days, then reordered by this
      device's own taps (the existing `trending.js` behaviour, kept).
- [x] Minimum active count before a category earns a chip (`p_min_active`, 5).
- [x] Falls back to a built-in list when the RPCs are unreachable, so a seller
      offline can still publish and the feed still has chips.
- [ ] Recompute chip ranking on a schedule rather than per session.
- [ ] Category is still unsearchable — wire it into the search index.
- [ ] The studio's category field has not been exercised against a real
      database, because the RPCs are not deployed yet.

---

## 3b. Feed migrated to the algorithm  ⚠ NEEDS 0019

`listListings` now calls `feed_page` for the supabase source. The browser no
longer re-sorts what comes back — doing so would silently undo the exploration
floor, which is the whole point of it — and it fetches one page instead of
pulling 500 rows and slicing them locally.

**`0019_feed_page_full.sql` must be applied.** 0017's `feed_page` returns a
subset of columns: no seller name, no poster flag, no description or specs.
Verified by rendering — every card currently reads "Seller". 0019 returns the
full shape the client already maps, plus the ranking fields, so a card is still
one round trip rather than two.

- [x] `feed_page` wired into `listListings`.
- [x] Fixtures keep the old local band-and-shuffle, since there is no database
      to ask.
- [x] `loadCatalogue` still fetches everything unranked — search is a local
      scan over the whole catalogue and must not be limited to a ranked page.
- [ ] Apply `0019`.

---

## 2b. Partner billboard — built

- [x] One slot at `partner_slot_first`, then every `partner_slot_every`, both
      read from `platform_config` so they tune without a deploy.
- [x] **One partner per appearance**, carrying that partner's name, tagline and
      their own CTA — so a student always knows who they are contacting. The
      slot is never a montage.
- [x] Labelled "Partner". An ad dressed as a student listing poisons the one
      thing this marketplace has, which is that everything in it is real.
- [x] Impressions counted only when the card is **actually on screen**, batched,
      server-side. Counting at render time would bill partners for cards nobody
      scrolled to, and that number is what we promise them.
- [x] CTA taps counted without intercepting the link, so long-press and
      open-in-new-tab still work and a failed count never costs the tap.
- [x] No partners signed up → `takePartner()` returns null and the position is an
      ordinary listing. An empty ad box is worse than no ad box.

---

## 4b. Migration errors — found and fixed

`0013`, `0014`, `0016` and `0018` applied. `0012`, `0015` and `0017` failed.
Three genuine bugs, all mine:

1. **`0012`** — `ALTER COLUMN ... TYPE` is refused on a column named in an RLS
   policy (*"cannot alter type of a column used in a policy definition"*), and
   two policies name `category`: `"students list goods, agents list housing"` on
   `listings` and `"signed in users post requests"` on `requests`. Both are now
   dropped before the alter and recreated verbatim after. Recreating them is not
   tidying — they are the supply-side lock and the one-open-request rule, and
   leaving either off would quietly let anyone list housing.
2. **`0015` and `0017`** — in a `language sql` function, `RETURNS TABLE` column
   names are in scope as parameters, so `... from public.platform_config where
   id` was an ambiguous reference between the config row's `id` and the
   function's own `id` output column. Qualified as `platform_config.id`.
3. **`0017`** — `record_lead` had the same collision in plpgsql: its OUT column
   was called `lead_count`, so `set lead_count = lead_count + 1` could not
   resolve. Renamed to `total_leads` and the UPDATE aliased.
4. **`0017`** — it redefines `feed_page` with an extra column, and
   `create or replace` cannot change a function's return type. Now drops by full
   signature first.

Also hardened `0012` to be re-runnable, since it may have partially applied
before failing, and stopped `ensure_category` raising on a one-letter category
(the slug CHECK requires two).

**Re-run in this order: `0012` → `0015` → `0017`.**

---

## 5. Likes and the personal library

- [x] **One screen, two tabs: `My listings` | `Saved`** — built as the profile
      page, not a separate Liked screen. Buying and selling are different
      intents and merging them makes both harder to scan.
- [x] **Profile is a full page now, not a popup.** Signed OUT deliberately stays
      the small one-button card — the easy sign-in was worth keeping, and a wall
      of empty dashboard is a bad first thing to show. It only becomes a page
      once there is something to put on it.
- [x] "My listings" shows the countdown, lead count against the ceiling, times
      relisted, and the relist button **with its price on it** — being charged an
      amount you were not shown is the fastest way to lose a seller.
- [x] The left edge of each card carries the lifecycle in colour, so the column
      can be scanned without reading.
- [x] Saved reads through `saved_listings`, not the per-device cache, so
      something saved on a phone is still there on a laptop.
- [x] **Like stays in the lightbox only** — already true in the feed: the tile's
      heart is `display: none` unless saved and has no click handler, so it was
      already a state indicator. `toggleSaved` is only reachable from the
      lightbox.
- [x] **Saved actually persists.** `saved.js` was localStorage-only — its own
      comment said it would become a table "once auth lands", auth landed, and
      it never did. So the profile's Saved tab, which reads `saved_listings`,
      was permanently empty however many hearts were tapped. It now writes
      through to the table, keeps working signed out, and MERGES device saves
      into the account on first sign-in so nothing saved before signing up is
      lost.
- [x] The tab-bar heart (was `aria-label="Shortlist"`, no handler at all) now
      opens the profile straight onto Saved.
- [ ] Rename "like" to "Save" in the remaining copy.

---

## 7. Leads — the one sign-in gate on the buying side

- [x] `contactSeller` replaces a `console.info` stub. Not signed in → the
      profile sheet opens instead.
- [x] `record_lead` (`0020`) returns the seller's WhatsApp, so the number is
      disclosed only at the moment a lead is recorded. It is deliberately NOT in
      the feed payload: the anon key is public, so returning it per listing
      would hand every seller's phone number to anyone who fetches the feed.
- [x] Re-contacting the same listing hands the number back WITHOUT counting a
      second lead — reopening a chat is not a new lead and the seller should not
      be charged one.
- [x] A listing at its lead ceiling refuses new enquiries rather than silently
      counting them.
- [x] Browsing, search, the lightbox and the student tools stay open. The gate
      is only here, because this is the only point where an account buys
      something real: an anonymous lead cannot be deduplicated, so "unique
      leads" would otherwise be invented rather than measured.
- [ ] Apply `0020`.

Bug found by rendering it: the feed's cursor puck floats above any sheet unless
that sheet is named in a `body:has(...)` rule in `grid.css`. The lightbox, ask,
board, panel and studio were all listed; the new profile was not, so the puck
sat on top of it. This is the third time this rule has needed a new entry —
worth turning into one class rather than a list of five.

---

## 6. Listing lifecycle and Bunny cost control

`listings.expires_at` already defaults to `now() + 14 days`.

- [ ] **7 days live** in the feed, then it drops out but stays visible to its
      owner as expired.
- [ ] **7-day grace** where relisting costs credits and is instant, because the
      video is still on Bunny.
- [ ] **Day 14: purge from Bunny.** Relisting after that means a fresh upload.
- [ ] **Purge on sold.** The owner did not raise this and it is the single
      cheapest saving available — a sold item's video has no value to anybody.
      Short grace (~3 days) then delete.
- [ ] Relist price = the card size chosen, same as a new post, since feed space
      is the scarce thing. Relisting **smaller** must be allowed and cheap.
- [ ] Encoding ceiling: cap resolution and duration at upload; do not retain the
      original after transcode.
- [ ] A scheduled job to actually run all of the above, plus a dry-run mode so we
      can see what a purge would delete before it deletes it.

---

## Open questions for the owner

1. Partner deal terms — is every partner genuinely equal share, or do some pay
   for more weight? Changes whether `weight` is a real field or always 1.
2. How many partners do you expect at launch? Under ~5 the single slot is
   plainly right; over ~20 the rotation gets thin and we revisit cadence.
3. Relist price — same as a new post, or discounted?
4. Do you want a written promise to partners about impression share? If so the
   counting has to be trustworthy from day one.
