# CBT engine — review of the supplied source

Notes from reading `quiz.html` / `quiz.css` / `quiz.js` (the WAEC/UTME daily-challenge
engine), and what carries into the FindOffCampus services app.

## Worth keeping — these are good

| Feature | Why it survives |
|---|---|
| Absolute-timestamp timer | Counts to a deadline rather than decrementing. Survives mobile tab throttling; a decrementing interval would gift time to anyone who switched away. |
| Question map grid | Answered / current / unanswered at a glance, with auto-scroll to the active box. Genuinely good exam UX. |
| Tiled per-student watermark | The only anti-piracy measure here that actually works — it does not stop a screenshot, it makes the screenshot traceable. |
| In-quiz calculator | Correct for a science/maths CBT. Sound state machine, handles chaining. |
| MathJax rendering | Non-negotiable for chemistry and maths questions. |
| Streak logic | 48-hour window with same-day guard — the right shape for a daily-habit product. |
| Shareable result card | html2canvas capture with branding. Strong organic growth loop. |
| Auto-advance after answering | 2.5s to read the explanation, then move on. Keeps pace up. |

## Must change

### 1. Scoring is client-authoritative — blocking, given coins buy airtime

The original holds the answer key in the browser, grades locally, and writes the
result and coin award straight to the database:

```js
const isCorrect = (index === data.correct);   // key is in memory
...
const coinsEarned = score * 2;
await updateDoc(userRef, { totalCoins: increment(coinsEarned) });
```

Anyone with devtools can read every answer before starting, or skip the quiz and write
their own coin balance. That was tolerable when coins were a scoreboard. **Once coins
convert to airtime it is a direct route to free money.**

Already addressed in `app/js/services/cbt/engine.js`: grading is an injected function,
the answer key is stripped before questions reach the view, and the engine never
computes a coin value. Awarding moves server-side, atomic, on the shared ledger.

### 2. Premium gating rests on localStorage

```js
const isPremiumUser = localStorage.getItem('waec_cached_premium') === 'true';
```

One devtools line unlocks review mode. Entitlement has to be checked server-side at
the point the protected content is served, not before it is rendered.

### 3. Anti-cheat is theatre and should be re-scoped

Blur-on-tab-switch and blocking PrintScreen / Ctrl+P are trivially bypassed and cost
real usability — a student who takes a call mid-quiz gets their screen blanked. The
watermark is the part that works. Recommend keeping the watermark, dropping the
keybinding interception, and keeping tab-switch detection only as a *logged signal*
for review rather than an active blur.

### 4. Smaller items

- `finishQuiz()` in review mode reveals the result screen without restoring the header
  it hid, leaving the view in a half-state.
- `answerHistory` is an object used with array semantics; works via numeric keys but is
  fragile. The rebuild uses a `Map`.
- Firebase config, question routing, quiz state and UI all live in one 900-line file.
  Split into engine / timer / view / data in the rebuild.

## Data model observed

- Collections: `daily_challenges`, `waec_questions`, `live_exam_recall`, `official_mocks`
- Document id: `{Subject}_Day{N}`; fields `questions[]`, `duration`, optional `lockTime`
- Question: `{ q, options[], correct, explanations[] }`
- User: `users/{email}` → `totalCoins`, `totalQuizzes`, `currentStreak`, `lastQuizDate`, `premiumStatus`
- History: `users/{email}/quiz_history/{WAEC_|UTME_}{Subject}_Day{N}`
- Coins: `score * 2`
