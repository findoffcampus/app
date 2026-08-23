# Launch readiness — audit before the community pitches

Audited against the **live** Supabase project and a real headless browser, not
against the migration files. Everything below was measured or probed; where I
could not test something from here, it says so plainly.

---

## 1. Blockers found

### 1.1 "Message seller" was dead for every listing — FIXED

There was **no UI anywhere for a seller to add a WhatsApp number**, and no
profile in the database had one. `record_lead` therefore returned a null
contact, and the button told every buyer *"this seller has not added a WhatsApp
number yet."*

The single most important action in the marketplace did not work.

Fixed: the profile page now has a WhatsApp field, which shouts (amber edge) at
any seller who has listings but no number, because such a seller is losing every
lead and has no way of knowing.

### 1.2 Nigerian numbers would have produced broken WhatsApp links — FIXED

`wa.me` needs `2348012345678`. Students type `0801 234 5678`. The contact button
stripped non-digits, which yields `08012345678` — which WhatsApp rejects as
invalid. **Every** message link would have failed, in a way that looks like the
seller's fault.

`core/phone.js` now normalises, and is used both where a number is saved and
where it is spent. Tested against `0801…`, `+234…`, `234…`, `8012…`, `00234…`,
landlines, and foreign numbers.

### 1.3 Anyone could have scraped every seller's phone number — MIGRATION WRITTEN, NOT APPLIED

`0011` granted `select (… whatsapp …) on profiles to anon`. The anon key is
public, so

```
GET /rest/v1/profiles?select=display_name,whatsapp
```

returns every student's phone number to anybody who types it — no account, no
meaningful rate limit. It has not bitten yet only because no profile had a
number. **The moment sellers start adding them at your pitch, it is live.**

`0021_protect_phone_numbers.sql` revokes it from `anon`. Numbers now come only
from `record_lead`, which is authenticated, deduplicated and ceiling-limited, so
a number cannot be obtained without leaving a lead record.

**→ APPLY 0021 BEFORE YOU PITCH.**

---

## 2. Verified working against the live project

Probed with the public anon key, the way a stranger would.

| Check | Result |
|---|---|
| `feed_page` | 200, 30 columns incl. `seller_name` — 0019 live |
| `top_categories` / `suggest_categories` | 200, 8 chips |
| `record_lead` anonymous | correctly refused, 401 "Sign in to contact a seller" |
| `next_partners`, `relist_price` | 200 |
| `platform_config` | readable, auto-approve **on** |
| anon read of `leads`, `saved_listings`, `coin_redemptions`, `media_purge_queue`, `credit_ledger`, `coin_ledger`, `wallets`, `coin_wallets` | all refused/empty — **no leaks** |
| anon listing visibility | 6 rows, 0 not `available` |
| Edge functions `create-upload`, `check-video`, `extract-specs` | deployed, reachable, reject unauthenticated |
| `create-upload` authorisation | verifies a real session AND the student domain server-side |
| Challenges seeded | 2 polls open, closing 24–26 Aug |
| `coin_config`, `credit_prices` | seeded, including the new relist tiers |
| Browser console on boot | **zero errors**, 8 tiles, 9 chips, real seller names |

---

## 3. Performance — measured, with an honest caveat

Cold cache each run, CPU throttled, mobile viewport, against a **gzip-serving**
server (what a CDN does).

### What is stable and reproducible

| | raw | gzipped |
|---|---|---|
| JavaScript | 433 KB | **129 KB** |
| CSS | 134 KB | **28 KB** |

**Boot downloads ~192 KB of code across 49 separate JS requests** before a single
listing appears. On a good connection the feed then pulls **~920 KB of video**
warming clips, which is by far the largest cost.

Where that JS goes:

| cluster | files | gzipped |
|---|---|---|
| services (CBT, quiz, poll, wallet, calculators, OAU course data) | 20 | 47 KB |
| feed | 11 | 33 KB |
| studio (camera, frame cutter, TUS uploader) | 5 | 18 KB |
| core / data / ui / search | 15 | 30 KB |

**A buyer who opens the app to browse currently downloads the video recorder,
the resumable uploader, the CBT quiz engine and the 106-course OAU database
before seeing one listing.** services + studio are **65 KB and 25 of the 49
requests** that are not needed to paint the feed.

### What is NOT reliable

End-to-end "time to first tile" swung wildly between runs (2.2 s to 25 s on the
same profile). The cause is that CDP throttling also throttles the calls to
Supabase, and this machine's own link to Supabase varies. Best clean run was
2.2 s on 4G / 7.3 s on 3G / 16.8 s on slow 3G / 33.9 s on 2G — treat those as
optimistic and the later runs as pessimistic. **Measure on the real deployed URL
from a phone before you rely on any figure.**

### An optimisation I tried and reverted

Added `<link rel="modulepreload">` for the 23 feed-critical modules, expecting to
collapse the module-discovery gap. Measured: **it made everything far worse** —
4G went 2.2 s → 14.5 s and both slow profiles timed out. Twenty-three preloads
saturate HTTP/1.1's six connections and starve the API and image requests.
Reverted; the file is back to how it was. Recorded here so nobody tries it again
without measuring.

### The change actually worth making (AFTER the pitch)

Load the studio and the services app with dynamic `import()` on idle rather than
at boot. That removes 65 KB and 25 requests from the critical path while keeping
them warm long before anyone taps Sell or swipes to Tools. It touches the boot
order of the two features you are demoing, which is why **I have not done it
tonight.**

---

## 4. Do these before you pitch

1. **Apply `0021_protect_phone_numbers.sql`.** Privacy blocker.
2. **Set your own WhatsApp number** on your profile, and check Message seller
   end to end on one of your listings from a second account.
3. **Settle the student-email question — this is the big one.** Listing requires
   `@student.oauife.edu.ng`, enforced in the edge function and in RLS. If the
   students in the room cannot get into that mailbox, **nobody in your audience
   can post a listing**, and your demo becomes browse-only. Decide now whether
   that is what you want; if not, it is a config change, not a code change.
4. **Confirm the live URL works from a phone on mobile data.** I could not reach
   `findoffcampus.github.io` from here (github.com resolves, github.io does not)
   so I could not verify the deployment, compression, or HTTP/2. Open it on your
   own phone with wifi off.
5. **Add at least one partner** through the admin panel so the billboard is not
   an empty slot during the demo — and it exercises the Bunny upload path.
6. **Seed a few listings yourself**, so a crowd arriving at once does not land on
   an near-empty feed.
7. **Make yourself admin** (`update public.profiles set role='admin' where id=…`)
   and leave the admin panel open on a second tab during the pitch, so you can
   see signups and pause anything abusive immediately.

---

## 5. Risks I could not test from here

- **Supabase free-tier limits under a crowd.** Concurrent connections and auth
  rate limits are the likely first wall if a hundred people sign in within a
  minute. Check your project's plan and quotas.
- **Google OAuth throttling** on a burst of first-time consents.
- **Bunny bandwidth** — video is ~920 KB per feed load on a good connection.
  A hundred people at once is roughly 90 MB. Know your allowance.
- **The live deployment itself** (see 4.4).
