# FindOffCampus — build backlog

Everything agreed in conversation, so nothing gets dropped. Ordered by what
unblocks what. `docs/BUILD-LOG.md` records how finished things were built and
which bugs are not worth rediscovering.

---

## Done

- [x] Design tokens, Onyx palette, flat 2D iOS shell
- [x] Masonry movie grid — 4 card sizes, fixed by position, one live tile
- [x] Hold-to-preview; tap opens instantly (double-tap removed — cost too much latency)
- [x] Lightbox detail view with pinned actions
- [x] On-device search — typos, student slang, phrases, `?q=` shareable
- [x] Trending-ranked filter pills, long-press to pin one
- [x] Edge tab to the services app (replaced the conflicting swipe)
- [x] Saved/loves store (localStorage, swaps to a table later)
- [x] General marketplace data model — 8 categories, condition, sold, price units
- [x] Visibility floor — feed bands: bumped → fresh (<48h) → rest
- [x] Migration `0001` — 5 tables, 14 policies, RLS verified blocking
- [x] Bunny Stream measured against real footage

---

## Now — finish the listing flow

- [x] Migration `0006` — description, specs jsonb, AI rate limit table
- [x] Edge Function `extract-specs` — Gemini Flash, schema-constrained output
- [x] Studio: one-line describe step, editable spec table, skip-if-slow
- [x] Apply `0006`, deploy `extract-specs`, set `GEMINI_API_KEY`
- [ ] Render the spec table in the lightbox
- [ ] Feed specs into the search index

## Now — credits and identity

- [x] **Migration `0002` — unified credits** (written, not yet applied)
      One balance. Daily grant resets, purchased never expires, atomic spend,
      full ledger. Costs all divide the grant so nothing is ever stranded.
- [x] Apply `0002` — done
- [ ] **Apply `0003_credit_hardening.sql` — URGENT, closes two credit-minting holes**
- [ ] Apply `0004_listing_card_size.sql`
- [ ] Apply `0005_listing_media_storage.sql` (poster + sprite bucket)
- [x] **Google sign-in** — provider live, `core/auth.js`, account sheet on the profile tab
- [x] Profile row created on first login; daily grant topped up on start
- [x] Minimal Supabase client (`core/supabase.js`) — hand-rolled, no 30 KB SDK
- [x] Supabase data adapter in `data/source.js`
- [ ] **Switch `dataSource` to supabase** — waiting on real listings to exist
- [ ] **Student lock end-to-end** — only `@student.oauife.edu.ng` reaches upload

## Next — the capture studio

The single biggest piece. Everything about video quality and cost is decided here.

- [x] Record in-app: `audio: false`, hard 20s cap, ~720p, capped bitrate (`studio/capture.js`)
- [x] Cover picker: sharpness-scored candidate frames, tap to choose
- [x] Card size chosen BEFORE recording, with a framing guide in the viewfinder
- [x] Choose card size — real proportions, real frame, real credit cost
- [x] Suggest a size from the video's aspect ratio (`suggestCardSize`)
- [x] Crop replaced by framing guide while filming
- [x] Generate poster on-device — measured 7.2–10.8 KB vs Bunny's 35 KB (`studio/frames.js`)
- [x] Sprite-sheet preview — 32.4 KB for 10 frames. All 6 tiles animated = 194.5 KB,
      LESS than 6 Bunny stills (210 KB). Motion in the grid is back on.
- [x] Render sprites in the grid with CSS `steps()` — activates once real listings exist
- [x] Edge Function `create-upload` — signed TUS, key never leaves the server
- [ ] Deploy `create-upload` + set secrets
- [x] Resumable TUS client (`studio/tus.js`) — resumes from the byte it reached

## Then — the marketplace loop

- [ ] WhatsApp lead tracking (dedup is already the `leads` primary key)
- [ ] Seller storefront — `listBySeller()` exists; shareable link for WhatsApp groups
- [ ] Saved/loves page on the heart tab
- [ ] Sell tab → the capture studio
- [ ] Profile tab — my listings, my credits, my stats
- [ ] Seller stats: "seen 43 times, 3 people tapped WhatsApp"
- [ ] Bump — atomic debit + `bumped_until`
- [ ] Auto-retire at 14 days; relist cheaper than new
- [ ] Lead cap per listing — stops the app being used as a funnel to an outside store

## Then — the services app (second product)

- [ ] Services shell and router (current panel is a placeholder)
- [ ] Daily challenge: code entry modal → quiz → results
- [ ] Server-side grading; coins credited atomically (coins ≠ credits)
- [ ] Coins wallet, airtime redemption
- [ ] Port from the supplied engine: question map, timer, calculator, MathJax, watermark
- [ ] Streaks, leaderboard, shareable result card
- [ ] Move aggregate + CGPA calculators into the structure

## Later

- [ ] Admin console — approvals, moderation, ledgers, vouchers
- [ ] Referral / affiliate tiers with commission on spend
- [ ] Price-band filter chips; saved searches and "tell me when X is listed"
- [ ] Want-ads (reverse marketplace)
- [ ] Bunny: drop 720p and MP4 fallback; consider token auth
- [ ] Signal capture for ranking — dwell, expand, lead tap, fast skip

---

## Open questions

| # | Question | Status |
|---|---|---|
| 1 | Charge per lead delivered instead of per upload? | Owner proposed; fraud + zero-balance need solving |
| 2 | Lead cap per listing before auto-retire | Agreed in principle, number undecided |
| 3 | Relist price | Cheaper than new; exact fraction undecided |
| 4 | Daily grant size and per-size costs | Live at 24 / 4-6-8-12 |
| 5 | Listing taxonomy | Solved: one line of plain English -> AI spec table (Gemini Flash) |
