# Build log

Running task list for the FindOffCampus rebuild. This is the source of truth for
what is done, what is next, and what is blocked. Updated as work lands.

Legend: `[x]` done · `[~]` in progress · `[ ]` not started · `[!]` blocked on you

---

## Phase 0 — Foundation

- [x] Repo structure (`app/`, `admin/`, `supabase/`, `docs/`, `legacy/`)
- [x] MVP moved to `legacy/`, gitignored
- [x] Design tokens — Onyx palette, flat/2D, iOS metrics (`app/css/tokens.css`)
- [x] Base layer — reset, app shell, safe areas, momentum scroll (`app/css/base.css`)
- [x] App shell markup + tab bar (`app/index.html`)
- [x] Media provider adapter, Cloudinary + Bunny (`app/js/core/media.js`)
- [x] Data source interface with deterministic seeded ordering (`app/js/data/source.js`)
- [x] Dev fixtures generated from 16 real MVP listings (`app/js/data/fixtures.js`)
- [ ] Supabase client + auth module
- [!] **Blocked:** new Supabase project — need URL, anon key, Google OAuth configured
- [ ] `profiles` / `wallets` / `ledger` migrations with RLS
- [ ] Atomic credit RPC (debit/credit + ledger write in one transaction)
- [ ] Starlite student-domain lock (UI gate + RLS insert policy)

## Phase 1 — Feed + video

### Grid (option A) — movie grid, the default view
- [x] Intertwined two-column masonry, ~7 items a screen (`app/js/feed/grid.js`)
- [x] Four card heights (196/236/292/356px), deterministic 8-card cycle
- [x] Sizes fixed by position — layout never reflows on scroll, only playback moves
- [x] Hold-to-preview — long-press plays in place, drift cancels it
- [x] Tile content: avatar, seller, title, price, duration, verified seal
- [x] Category chips (All / Housing / Marketplace / Roommates)
- [x] Lightbox on tap — blurred backdrop, card lifts, plays with sound
- [x] Full-screen immersive view REMOVED entirely
- [x] Deep link `#listing/<id>` opens a listing directly (shareable)
- [x] Filter bar moved OUT of the grid (as a grid item its row collapsed to 0)
- [ ] Preserve the tapped set when entering immersive (option D)
- [ ] Signal capture: dwell, expand, lead tap, fast skip

- [x] HLS adaptive-bitrate player with lazy hls.js, MP4 fallback (`app/js/feed/player.js`)
- [x] Windowed snap feed, single IntersectionObserver (`app/js/feed/feed.js`)
- [x] Listing card + skeleton states (`app/css/components/feed.css`)
- [x] Verified: Cloudinary `sp_auto` returns a real 3-rung ladder (720p / 540p / 270p)
- [ ] Pull-to-refresh
- [ ] Details overlay (opens on tap — gesture model settled)
- [ ] Signed upload pipeline via Edge Function
- [ ] Listing create flow per category

## Phase 2 — Marketplace
- [ ] Category tabs, likes, shortlist, leads, reports, search/filter

## Phase 3 — Money
- [ ] Vouchers, promo codes, Bump engine, agent upload fee

## Phase 4 — Admin console
- [ ] Rebuilt against new schema

## Phase 5 — Services app (second web app)

Treated as a product in its own right, not a panel. Owner supplied a working CBT
engine to build on — review in `docs/CBT-PORT-NOTES.md`.

- [x] Quiz engine core — pure state machine, injected grading (`app/js/services/cbt/engine.js`)
- [x] Exam timer — absolute deadline, resync on tab return (`app/js/services/cbt/timer.js`)
- [x] Services app shell + navigation stack (`app/js/services/app.js`, `router.js`)
- [x] Services home screen — streak, coins, today's challenge, tools (`views/home.js`)
- [x] Calculators promoted to full screens (`views/calculators.js`)
- [ ] Daily challenge: code entry modal -> quiz -> results
- [ ] Server-side grading + atomic coin award
- [ ] Coins wallet + airtime redemption
- [ ] Question map grid, in-quiz calculator, MathJax
- [ ] Streaks, leaderboard, shareable result card
- [x] Tools migrated into the services structure

## Phase 6 — Utility panel + dual-pane

- [x] Swipe-left panel with axis-locked gesture (`app/js/tools/panel.js`)
- [x] Post-UTME aggregate calculator (`app/js/tools/aggregate.js`)
- [x] CGPA calculator + class of degree (`app/js/tools/cgpa.js`)
- [ ] CBT practice — placeholder in place, needs a question bank
- [ ] Hostel budget planner
- [ ] Freshers' move-in checklist
- [x] Desktop: fixed window-in-window, macOS-style chrome (`app/css/components/desktop.css`)
- [x] Wide horizontal shell 1360x820; marketplace 380-460px, tools ~2.1x wider
- [x] Services pane bounded 360–760px; panes grow together, not independently
- [x] Free-drag divider REMOVED — it distorted the phone shape
- [x] Tablet fallback — header Tools button, reachable without touch
- [ ] Wire the real CBT engine (owner has existing code to hand over)

## Phase 7 — Affiliate pipeline
- [ ] `referred_by`, partner tiers, commission on fee events

---

## Blocked on you

| # | Needed | For |
|---|---|---|
| 1 | New Supabase project URL + anon key, Google OAuth configured | Phase 0 auth, all persistence |
| 2 | Stop Live Server (port 5502) so the duplicate `FindOffCampus/` at repo root can be deleted | Housekeeping |
| 3 | Bunny account + Stream library id, API key in gitignored `.env` | Build the upload pipeline **directly on Bunny** — do not build a Cloudinary one and throw it away. Existing footage stays on Cloudinary; the adapter reads `provider` per listing so both coexist. |
| 4 | The existing CBT engine source | Phase 5 — build on it rather than reinventing |
| 5 | Current OAU aggregate weighting | Correcting `WEIGHTS` in `aggregate.js` |

## Verification

UI work is checked by rendering it headlessly and looking at the result before
reporting — not by reading CSS. Chrome is at
`C:\Program Files\Google\Chrome\Application\chrome.exe`:

```
chrome --headless=new --disable-gpu --screenshot=out.png --window-size=1400,900 <url>
```

`?debug=layout` dumps measured geometry (element rects, computed grid tracks) into a
`<pre id="dbg">`, readable with `--dump-dom`. That is what caught the collapsed grid
rows and the zero-height chips row.

Note: headless Chrome clamps its window to ~500px wide, so phone widths must be
checked by embedding the app in a fixed-width iframe, not via `--window-size=412`.

## Measured facts worth not re-litigating

Same clip, live Cloudinary account:

| Format | Size |
|---|---|
| Static JPG poster | 9.8 KB |
| 3s clip MP4 (w_400) | 127 KB |
| Animated GIF 200px | 663 KB (2 frames) |
| Animated WebP 200px | 940 KB |
| Animated GIF 400px | 2,235 KB (2 frames) |
| Full MP4 | 5,222 KB |

Cloudinary's `e_preview` returns a **static** single-frame WebP, not an animated one.
Animated formats cost 5–18x a short clip, so "every tile moves" is unaffordable.
Grid = stills + one live tile, ~186 KB/screen, one decoder.

Bunny Stream generates its own preview animations; if those land near 100 KB the
motion-everywhere design returns. Measure when a Bunny library exists.

## Open decisions

- **Gesture model — settled.** Details open on tap; swipe-left belongs to the
  utility panel. The swipe is axis-locked so vertical feed scrolling always wins
  a tie, and drags starting within 24px of the screen edge are ignored so the OS
  back gesture is untouched.
- **Aggregate formula — needs confirming.** The calculator currently weights
  JAMB 50% / O'level 50%. Universities revise this most years and the code flags
  it prominently; the weights sit in one constant in `aggregate.js`. Confirm
  against the current OAU brochure before this is promoted as authoritative.
- **Affiliate policy** — three questions parked until Phase 7, recommendations
  recorded in the plan.

## Notes

- Two Cloudinary accounts hold existing footage (`dkkyqtyei`, `dthnmudwj`) because
  the MVP stored absolute URLs. The rebuild stores provider ids instead, so the
  Bunny move will not repeat this.
- `legacy/` is reference only. Nothing in the rebuild imports from it.

## Verifying UI work

Screenshot the running app and look at it before reporting anything as done.
Reading the CSS does not catch layout collapse; three separate bugs shipped that way.

```
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu \
  --hide-scrollbars --virtual-time-budget=9000 \
  --screenshot=out.png --window-size=1400,900 http://127.0.0.1:5555/index.html
```

`?debug=layout` dumps measured geometry (element rects, computed grid tracks) into a
`<pre id="dbg">`, readable with `--dump-dom`. That is what found `grid-template-rows: 0px`
after two wrong guesses.

Note: headless Chrome clamps its window to ~500px wide, so `--window-size=412` lays out
at 500 and captures at 412, which looks like a clipping bug but is not. To check real
phone width, load the page in a fixed-width iframe and screenshot that instead.

## Marketplace: general model + on-device search

The app was housing-shaped because it inherited the MVP's schema. Corrected.

### Data model (generalised)
- 8 categories: electronics, appliances, furniture, books, fashion, housing, roommate, other
- `condition` (new / fairly-used / used), `priceUnit` (item vs year), `sellerId`,
  `createdAt`, `viewCount`, and a real `sold` status
- Sold listings leave the feed but stay on the seller's storefront
- Fixtures now store timestamps RELATIVE (`createdAtDaysAgo`, `bumpedForHours`) and
  resolve against `Date.now()` at import. Absolute epochs silently went stale and
  nothing was ever "fresh" or "bumped".

### Visibility floor (supply-side survival)
Feed ranks in three bands, shuffled within each: **bumped → fresh (< 48h) → the rest**.
The fresh band is the guaranteed floor every new listing gets regardless of
performance. Without it a campus marketplace starves its newest sellers, they stop
posting, and supply collapses — and paid Bump reads as extortion rather than an
upgrade. Bump sits on top of the floor, never instead of it.

### Search — the whole catalogue lives on the device
3,000 listings ≈ **255 KB uncompressed** (~60–70 KB gzipped), query time **~13ms**.
So: no debounce, no spinner, no request per keystroke, and it works offline.
Handles typos (`matress`, `refrigirator`, `labtop`), student slang (`fridge`, `lappy`,
`pc`, `handout`, `roomie`, `selfcon`), phrases (`self contain`), and requires every
term to match so `laptop mattress` returns nothing. `cheap`/`good` are dropped as
noise — every seller says them. `?q=` makes a search shareable.

### Bugs found by testing, worth not repeating
1. **Synonyms as extra required terms.** `fridge` expanded to `refrigerator` AND
   `fridge`; no listing contains both, so synonyms made search strictly worse.
   They must be *alternatives* within a term.
2. **Load race.** `mountGrid` starts a load immediately; an early `setQuery` was
   dropped because `loading` was still true, then the stale page rendered over it.
   Fixed with a generation counter — a load whose generation is superseded discards
   its results.
3. **Anything placed inside `.grid` collapses.** The masonry uses an 8px row unit, so
   a full-width child (chips, search status) lands in an 8px row and gets covered by
   the first card. Chrome belongs in `.market`, outside the grid. This bug has now
   appeared twice; check it whenever adding UI near the grid.

## Tile redesign — summary on the card, detail on tap

A buyer should read a card in one glance and get everything else one tap later.

### The card carries four facts, in four fixed zones
- **top left** — exactly ONE status pill. Priority: SOLD OUT > BUMPED > NEW.
  Stacking "bumped" and "new" said nothing extra (a bumped listing is nearly always
  new) and made the card busy. Listings are cleared every week or two, so NEW means
  recently posted, not "unused item".
- **top right** — price pill. This corner used to hold the mute button; a buyer
  looking at a mattress does not need audio, and the corner is worth more than the
  feature. Audio is gone from the grid and the lightbox both.
- **bottom line 1** — the product title.
- **bottom line 2** — avatar, seller, verified seal, and view count, as one muted row
  so four facts do not read as four things.

### The lightbox carries the rest
Condition, category, location, views, tags, time since posted, and a **pinned**
action row. The CTA was initially inside the scrolling body and fell below the fold —
the primary action can never require a scroll. The media now yields (`max-height: 46dvh`)
instead of pushing the buttons off the card.

### Gestures: tap opens, double tap saves, hold previews
Saved items live in `app/js/core/saved.js` — a localStorage-backed set behind a small
interface, so it becomes a table with RLS later without touching callers.

**Known trade-off:** the first tap waits 240ms to see whether a second is coming.
That is the honest cost of three gestures on one card; without it a double tap fires
an open underneath itself. If that lag is felt, the alternative is to move
double-tap-to-save into the lightbox, where a single tap has no action, and open
with zero delay.

## Gestures and filters

- **Double-tap-to-save removed.** It forced tap-to-open to wait 240ms. Latency on the
  primary action is never an acceptable price for a secondary gesture. Saving lives on
  the lightbox's heart button.
- **Swipe-left removed, replaced by an edge tab.** The swipe shared its surface with
  tap-to-open, so a horizontal drag starting on a card was ambiguous. A slim vertical
  tab now sits on the right edge; it moves to the left edge and flips its chevron once
  the services app is showing.
- **Filter pills rank themselves** (`app/js/search/trending.js`). Order is driven by
  recency-weighted usage, seeded on day one by how much supply each category has so it
  is not alphabetical noise. Long-press pins one pill to the front permanently.
  Long-press is safe on a pill — unlike on a card, it competes with nothing.

## Identity and credits

- **Google OAuth live.** Verified end to end: `/auth/v1/authorize?provider=google`
  returns a 302 to Google with the correct callback.
- **`core/supabase.js` is hand-rolled** — no official SDK. It is ~30 KB gzipped for
  realtime, storage and admin surfaces this app never touches; we need query, rpc and
  a session, which is under 200 lines of fetch. On these users' connections, unused
  JavaScript is a real cost.
- **`core/auth.js`** completes the redirect, creates the profile row on first sign-in,
  and calls `refresh_daily_credits` on every start. That function is idempotent per
  day, so it replaces a cron job that could silently fail and leave sellers with no
  allowance.
- The student check in `auth.js` is **interface only** — it decides whether the sell
  button shows. The real lock is `is_student()` in the database, reading the email
  from the JWT. Anything decided in the client can be bypassed with devtools.

## Migration 0002 — credits

One balance, two pots: `granted` (daily, resets) and `purchased` (never expires),
spending the grant first. Costs all divide the grant of 24 (4/6/8/12 by card size, 8
to bump, 2 to relist) so a balance can always be spent to exactly zero — an earlier
25/13/8 scheme stranded credits and read as broken.

`spend_credits()` locks the wallet row, so two uploads fired at once cannot both spend
the same credits. `grant_credits()` is revoked from `anon` and `authenticated`: there
is no client-callable path that increases a balance, only a server-side webhook.

## Two credit-minting bugs I shipped in 0002 (fixed in 0003)

Both were exploitable by any signed-in user, and credits are bought with real money.

**`revoke ... from anon, authenticated` does nothing.** Postgres grants EXECUTE on a
new function to **PUBLIC**; those roles inherit it, so revoking from them by name
leaves the grant in place. Proven against the live database — calling `grant_credits`
with only the anon key returned a *foreign-key* error, not a permission error, meaning
it ran. With a real user id (and `profiles` is public-readable, so anyone can find
their own) it would have credited any amount. Always `revoke ... from public`.

**A grant size passed as a function argument is not a policy.**
`refresh_daily_credits(grant_size integer default 24)` took the amount from the
caller. `refresh_daily_credits(999999)` would have worked. The value now lives in
`credit_prices` and the function takes no arguments.

General rule for this codebase: any `security definer` function that moves a balance
must be revoked from PUBLIC first, then granted only to the roles that need it, and
must never accept an amount from the client.

## Where each asset lives

| Asset | Host | Size | Why there |
|---|---|---|---|
| Video | Bunny Stream | 2–3 MB | Cheap delivery bandwidth, ABR ladder, resumable TUS |
| Poster | Supabase Storage | 7–11 KB | Bunny cannot resize; its only thumbnail is 35 KB |
| Sprite | Supabase Storage | ~32 KB | Bunny has no sprite concept at all |

Path layout is `{user_id}/{video_id}/poster.webp`. The owner id being the first
segment is what makes the storage policy checkable without a second table.

The images are uploaded **after** the video and **before** the credit spend, and a
failure to store them is caught rather than thrown: the video is already safe by then,
so the listing degrades to a host thumbnail instead of being lost.

## Verifying UI: node --check is not enough

`node --check` passed a file containing a literal newline inside a single-quoted
string. The browser did not — it threw `Uncaught SyntaxError` and the feed rendered
zero tiles. Always confirm with a real page load:

```
chrome --headless=new --disable-gpu --virtual-time-budget=9000 \
  --enable-logging=stderr --log-level=0 --dump-dom http://127.0.0.1:5555/index.html \
  2>&1 >/dev/null | grep -i CONSOLE
```

## Auth redirect: the origin must match exactly, path included

Supabase matches the **whole** redirect URL. The app is served from the repo root, so
it lives at `/app/`, and a bare origin entry does not match `http://host:5502/app/` —
it needs a wildcard (`http://host:5502/**`). When no entry matches, Supabase silently
falls back to the Site URL, which looks like "sign-in did nothing" rather than an
error. `captureRedirect()` now logs the exact origin to allow-list.

For phone testing the dev server must bind `0.0.0.0`, not `127.0.0.1` — on a phone,
127.0.0.1 is the phone itself.

## Studio flow, second pass

Reordered on the owner's suggestion, and it is better:

**size → record (with a framing guide) → tap a sharp frame → details**

Choosing the card first means the viewfinder can show exactly what the card will
keep, so the seller composes for it while filming. That removed the need for a crop
step and the focus slider entirely.

The cover slider is gone. Scrubbing a clip with a range input on a phone is fiddly and
usually lands on a blurred frame mid-pan. Instead `candidateFrames()` samples twelve
points, scores each for sharpness, and offers the best few spread across the clip —
one tap, and every option is already worth using.

**Sharpness is gradient energy**: sum the luma difference between neighbouring pixels.
Blur means gentle transitions and a low score; crisp edges score high. Runs on a 64px
probe canvas, ~2.2s for a whole clip on a laptop.

### A bug that testing caught and reading would not

The first version returned `NaN` for every score, so it silently degraded to "evenly
spaced frames" while looking like it worked. The loop stopped one pixel short of each
edge but each sample reads **two** pixels right and **two** rows down, so it indexed
past the pixel array — `undefined` in arithmetic gives `NaN`, and one `NaN` poisons the
sum. Bounds must be `h - 2` / `w - 2`.

## Local testing works — the earlier claim was wrong

`localhost` **is** a secure context, so `getUserMedia` works at `http://localhost:5555`
with a laptop webcam. Only a LAN IP on a phone fails. There is no need to push to
Vercel to test capture.

Headless with a synthetic camera, for automated checks:

```
chrome --headless=new --disable-gpu \
  --use-fake-device-for-media-stream --use-fake-ui-for-media-stream \
  --autoplay-policy=no-user-gesture-required http://localhost:5555/...
```

Note: `--virtual-time-budget` starves the media pipeline — video decode and seeking
never complete under it. Use real time for anything touching video.

## Gemini: thinking tokens come out of maxOutputTokens

`gemini-3.6-flash` reasons before answering, and that reasoning is charged against
`maxOutputTokens` — not counted separately. Measured on a real listing:

| | tokens |
|---|---|
| thinking | 614 |
| actual answer | 53 |

With `maxOutputTokens: 500` the model spent everything thinking, emitted `{"` and
stopped. `finishReason` was `MAX_TOKENS`, but because the code only tried to parse the
text it surfaced as "unreadable result" — a truncation wearing a parse error's clothes,
which cost several rounds to identify.

Budget is now 2048, and `MAX_TOKENS` is reported as truncation in its own right.
`thinkingConfig: { thinkingBudget: 0 }` is **rejected** by this model with a 400, so
thinking cannot simply be switched off; it has to be budgeted for.

Also worth knowing: `gemini-2.0-flash` is retired. The model list endpoint
(`/v1beta/models?key=`) is the authority on what a key can actually call — Google's
404 message suggests a replacement that may or may not exist for you.

### Diagnosis notes

- Errors from an upstream API must be passed through, not summarised. Every round of
  this bug was lost to a message that hid the actionable part.
- `scripts/check-gemini.sh` lists callable models and dumps a raw reply.
- An env var written as `Gemini API Key = value` is not an env var. Names take no
  spaces; the file parsed but the key was invisible to every consumer.

## A grid row sizes to its content unless you stop it

Three separate bugs in this codebase have now had the same cause, so it is worth
stating once: **an `auto` (or default) grid row grows to fit its content, even when the
container has a fixed height.** The content wins; the box overflows.

1. `.grid` — tiles were `position: absolute` inside, so rows measured zero and cards
   piled on top of each other.
2. `.app` — `grid-template-rows: auto 1fr` with a `display: none` window bar. The
   hidden child left the grid, the frame inherited the `auto` row, and the shell sized
   to its content. Invisible until the feed was short enough not to fill the screen.
3. `.studio` — an implicit `auto` row grew to **1072px inside a 780px box**. The sheet
   overflowed, its body never became a scroll container, and the footer was laid out
   200px below the window. The Publish button was rendered and positioned correctly
   within a sheet that was itself the wrong size — no amount of scrolling could reach
   it.

The fix in every case is the same shape: **`minmax(0, 1fr)`, not `1fr` or `auto`.** The
zero minimum is the part that matters — it permits the row to be smaller than its
content, which is what forces the inner element to scroll instead of grow.

Corollary: prefer flex for a shell whose children may be hidden at some breakpoints.
Flex redistributes when a child disappears; grid re-assigns rows and silently changes
which child lands where.

### Diagnosing this class of bug

Screenshots show the symptom; only measurement shows the cause. Dump
`getBoundingClientRect()` and `getComputedStyle().gridTemplateRows` for the whole
chain. The giveaway is a row larger than the element that holds it:

```
.studio    h=780   rows=1072px      <- row exceeds its own box
.st-sheet  h=1072  rows=52px 947px 73px
.st-foot   top=1083                 <- below a frame ending at 864
```

Two process notes, both learned the hard way here: measure the FAILING case, not a
simplified one (a reduced harness fit inside the box and passed, hiding the bug); and
cache-bust stylesheets in test harnesses, or a "fix" gets verified against the old CSS.

---

## Sprites removed; the real clip warmed instead

The animated sprite sheet is gone. Tiles now show one cover frame, and the
grid downloads the opening of the clips the user is most likely to play.

### Measured, on our own four listings

| asset | measured |
|---|---|
| cover frame (`poster.webp`, ours) | **2.7 – 7.4 KB**, mean 5.3 KB |
| sprite sheet, 30 frames (deleted) | 12.8 – 61.1 KB, mean 38.3 KB |
| Bunny `thumbnail.jpg` (fallback) | 14.3 – 20.2 KB, mean 17.7 KB |
| HLS segment 0, 240p — **4 seconds of real video** | 79 – 103 KB |
| HLS segment 0, 360p | 202 KB |
| HLS segment 0, 480p | 299 KB |
| whole 20s clip at the 480p cap (500 kbps measured) | ~1,250 KB |

Bunny cuts 4-second segments. Playback begins when segment 0 lands, so
"instant" costs one segment, not half a file.

### Per screen of six tiles

Warmed openings measure 79–103 KB; 90 KB is used below as the mean.

| | bytes | clips ready to play |
|---|---|---|
| before — 6 posters + 6 sprites | 262 KB | 0 |
| now, on 2G or Data Saver — posters only | **32 KB** | 0 |
| now, on 3G — 6 posters + 2 warmed | **212 KB** | 2 |
| now, on 4G — 6 posters + 4 warmed | 392 KB | 4 |
| rejected — 6 posters + 50% of each clip | 3,782 KB | 6 |

The budget is set from `navigator.connection`, so the worse the connection the
less is spent speculatively. On 2G the grid also stops auto-playing the centre
tile: refusing to spend 90 KB warming while streaming 25 KB/s indefinitely
would be incoherent, and five minutes of browsing at that rate is 7 MB of
someone's bundle spent on video they never chose.

### Time from "play this" to first frame buffered — wall clock

| | |
|---|---|
| cold, new `Hls()` per tile (what shipped before) | **1529 ms** |
| warmed, new `Hls()` per tile | 96 ms |
| warmed, one `Hls()` reused across tiles | **11 ms** |

Warming removes the download; reusing the player removes the ~90 ms of MSE and
SourceBuffer setup that is left. Both were needed. The grid therefore owns
exactly one `<video>` and one hls.js instance and moves that element into
whichever tile is playing — which also makes the one-decoder rule structural
rather than a convention, and drops a forty-tile feed from forty `<video>`
elements to one.

Cursor dwell went 300 ms → 90 ms, since the wait no longer hides a download.

### Also fixed

- The lightbox rendered four hardcoded rows and silently dropped
  `listings.specs` — the table the seller built and approved in the studio. It
  now renders the seller's own sentence and the full table.
- `.lb-body` hides its scrollbar, so a table longer than the card looked like it
  simply stopped. Added a bottom fade that clears at the end of the scroll.
- The Magic Cursor floated over the lightbox and the compose sheet.
- On touch the puck parked at a fixed corner while a different tile played. It
  now parks on whichever tile the spotlight chose.

`0008_drop_sprites.sql` drops `has_sprite` and `sprite_frames`; the four
`sprite.webp` objects were deleted from storage.

---

## OAU aggregate calculator — rebuilt as an admission-chance engine

The old `aggregate.js` scored 50 JAMB / 50 O'level with **no Post-UTME component
at all**, which is not how OAU admits anybody. Replaced wholesale.

### The real formula, 50 : 40 : 10

| Part | Conversion | Max |
|---|---|---|
| UTME | score out of 400, ÷ 8 | 50 |
| Post-UTME | raw screening score, already out of 40 | 40 |
| O'level | five subjects as points (A1=10 … C6=5), ÷ 5 | 10 |

A grade below C6 is a **disqualification**, not a zero, so `OLEVEL_POINTS` holds
those as `null` and the caller has to decide what to say rather than quietly
averaging a zero in.

### The screen is built around the inversion, not the aggregate

Most people opening this a few days before Post-UTME have no Post-UTME score.
Their aggregate is out of 60, and printing "47.3" beside a cut-off of 81.4 is
worse than printing nothing. So `secured` is a separate field from `aggregate`,
`aggregate` stays null until a real score exists, and the hero number is
**"you need 36 out of 40"** — `postUtmeNeededFor()`, plain arithmetic, no model,
works offline. A 0–40 slider sits under it and starts pre-positioned at exactly
the score needed, so its first reading is already the answer.

### Files

| File | What it holds |
|---|---|
| `services/data/oau-subjects.js` | 45 canonical WAEC subject names — the brochure spells the same subject three ways |
| `services/data/oau-courses.js` | O'level requirements for all **106 courses**, extracted from the brochure |
| `services/data/oau-states.js` | Catchment / ELDS classification, and the state-spelling normaliser |
| `services/tools/aggregate.js` | The 50:40:10 maths and the inversion |
| `services/tools/oau-cutoffs.js` | Cut-off lookup and the chance estimate |
| `services/views/aggregate.js` | The screen |
| `css/components/aggregate.css` | Its styles (services.css had hit 900 lines) |

Course and faculty names in `oau-courses.js` match `oau_cutoffs.json` **exactly**
— that is the join key, and the brochure disagrees with the cut-off tables on
names ("Nursing" vs "Nursing Science", "Metallurgical and Materials Engineering"
vs "Materials Science and Engineering"). A check script confirms 106/106 join,
no unknown subject names, and every course totalling exactly five slots;
`assertShape()` re-checks the last one at module load so a typo fails loudly
instead of dividing by the wrong number.

### Subject entry — prefilled, not enforced

**English is the only locked row**, and only because all 106 courses require it —
that is true by construction rather than by policy. It renders as a plain label
with a gold edge, not a disabled input, because a greyed-out select reads as
"broken" whereas a label reads as "settled".

Every other row is an ordinary picker, prefilled from the brochure. An earlier
version locked all the brochure-required subjects; the owner corrected it, and
the reasoning is worth keeping: this app does not set OAU admission policy, OAU
revises its requirements without notice, and a locked field turns a stale copy
of the brochure into a wall the student cannot get around until we ship an
update. The autofill exists to save taps, not to adjudicate.

Each picker leads with an optgroup of that course's own subjects — its brochure
requirements plus every pool it draws on — with the full WAEC list underneath.
One tap for almost everybody, no dead end for anybody. Two rows cannot land on
the same subject: the option disappears from the other select rather than being
validated after the fact.

16 courses have cut-offs but **no brochure row** (Cybersecurity, Software
Engineering, Science Laboratory Technology, most of Education). Rather than
guessing per course, they inherit their faculty's uniform pattern and are marked
`inferred`, which surfaces a warning on the screen. For Education that fallback
is the brochure's own catch-all — several listed Education courses literally say
"English plus any 4 as listed in Education History above".

### The chance figure is computed here, never by a model

A logistic on the margin above/below the applicable cut-off, with steepness set
by how far that cut-off actually moved between the two sessions on record — a
course that jumped two points year on year cannot be predicted as confidently as
one that held steady, and the estimate hedges towards 50% instead of faking
precision. Clamped to 3–95%: admissions depend on how many people apply this
year, which is not in the table.

Cut-offs resolve to the **lowest applicable track**, not merit. A candidate is
considered on merit *and* catchment *and* ELDS, and merit is the figure everyone
quotes and the one that makes a catchment candidate think they have no chance.
`"elds": {"All": 50}` means every ELDS state cleared at the floor.

### Verified by rendering it

Driven headlessly at 420px and 1360px, filled in as a student would, screenshots
read back. Fixed on the strength of what the images showed, not what the code
implied:

- The medical fifth slot showed "Choose subject…" instead of pre-filling
  Mathematics — the "pre-fill only small pools" heuristic got the one case with
  a long pool *and* a documented usual answer exactly backwards. Groups can now
  set `suggest` explicitly.
- The Post-UTME slider was live while the result still said the form was
  incomplete.
- The chance bar stayed grey on first paint; `data-band` was only being set on
  the slider path.
- The breakdown's Post-UTME row sat on "—" while the slider read 36.
- "Your applicable cut-off moved down 0 points between the two sessions."
- A full-sentence hint was right-aligned because it shared a class with the
  header hints that sit opposite a title.

Zero console errors booting the real app; the tool mounts docked beside the feed
on desktop and in the sliding panel on mobile.

### Open — needs the owner

- **13 empty cells in `oau_cutoffs.json`**, including all seven Environmental
  Design courses for 2024/25. Those courses show one session only.
- **Pharmacy** follows the brochure's fixed five. The "best remaining fifth
  subject" latitude was applied only to the four College of Health Sciences
  courses, since that is the extent the owner was confident about.
- Only two sessions of cut-off history exist, so "trend" is one comparison.
