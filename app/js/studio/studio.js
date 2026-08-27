/**
 * The capture studio.
 *
 * Record → pick a thumbnail → choose the card → describe it → publish.
 *
 * Everything that decides cost happens before upload: the clip is capped at 20s
 * with no audio, and the poster and animated preview are cut here on the phone.
 * Bunny cannot resize an image, so if we did not cut our own the grid would pay
 * 35 KB a tile instead of 8.
 *
 * The card size is not decoration. It is what the seller pays for, and it is
 * also the crop — a short card keeps the middle of a tall clip. So the size
 * picker shows the real proportions with the real frame inside, and the price,
 * before a credit is spent.
 */

import { isSupported, openCamera, closeCamera, record, MAX_SECONDS } from './capture.js';
import { loadVideo, posterAt, candidateFrames } from './frames.js';
import { select } from '../core/supabase.js';
import { callFunction } from './upload.js';
import { isStudent, creditBalance, account } from '../core/auth.js';
import { CONFIG } from '../core/config.js';
import { saveWhatsapp as persistWhatsapp } from '../core/contact.js';
import {
  suggestCategories,
  normalise as normaliseCategory,
  labelOf as labelOfCategory,
} from '../data/categories.js';

const CARD_SIZES = [
  { id: 'short',    label: 'Short',    ratio: 1.0,  priceKey: 'listing_short' },
  { id: 'medium',   label: 'Medium',   ratio: 1.2,  priceKey: 'listing_medium' },
  { id: 'tall',     label: 'Tall',     ratio: 1.48, priceKey: 'listing_tall' },
  { id: 'featured', label: 'Featured', ratio: 1.8,  priceKey: 'listing_featured' },
];

/* No hardcoded category list any more — sellers type their own and the popular
   ones earn a chip in the feed. See `data/categories.js`; the suggestions are
   what stop the same category being invented under four spellings. */

const CONDITIONS = [
  ['new', 'New'], ['fairly_used', 'Fairly used'], ['used', 'Used'],
];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/**
 * The last thing before Publish: can a buyer actually reach you?
 *
 * A listing by a seller with no WhatsApp number is worse than no listing — it
 * takes a slot in the feed, spends credits, collects views, and every buyer who
 * taps Message is told the seller cannot be contacted. The seller has no way of
 * knowing any of that is happening.
 *
 * So it is asked for HERE, inline, at the moment it matters, rather than being
 * a setting they might find later. Sending them to the profile page mid-upload
 * would lose the draft.
 */
function contactWarning() {
  const { profile } = account();
  if (profile?.whatsapp) return '';

  return `
    <div class="st-warn" data-wa-warn>
      <strong>Buyers cannot reach you yet</strong>
      <p>Your listing needs a WhatsApp number, or the Message button on it will
         tell buyers you have not added one. It takes a second.</p>
      <div class="st-warn-row">
        <input class="st-input" data-wa type="tel" inputmode="tel" maxlength="20"
               placeholder="0801 234 5678" autocomplete="tel">
        <button class="st-warn-save" data-wa-save type="button">Save</button>
      </div>
      <p class="st-warn-msg" data-wa-msg></p>
    </div>`;
}

export function mountStudio(host) {
  const el = document.createElement('div');
  el.className = 'studio';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Create a listing');
  host.appendChild(el);

  /* ------------------------------------------------------------- state -- */

  let stream = null;
  let clip = null;          // { blob, mime, ms }
  let media = null;         // { video, release }
  let prices = {};
  let step = 'intro';
  let board = null;         // mounted the first time it is actually opened

  const draft = {
    posterTime: 0.5,
    size: 'tall',
    category: 'electronics',
    condition: 'fairly_used',
    title: '',
    price: '',
    area: '',
    description: '',
    specs: [],            // [{label, value}] — seller-approved before publish
    specsReviewed: false,
  };

  const MAX_DESC = 200;

  // What the last extraction attempt did, so the details screen can say so
  // rather than leaving the seller guessing why there is no table.
  let aiState = { status: 'idle', message: '' };

  // What publishing is doing right now, so the seller sees movement rather than
  // a spinner that might mean anything.
  let saveState = { stage: '', pct: 0 };
  let published = null;

  const costOf = (sizeId) =>
    prices[CARD_SIZES.find((s) => s.id === sizeId)?.priceKey] ?? 0;

  /* -------------------------------------------------------------- views -- */

  function view() {
    switch (step) {
      case 'intro':     return introView();
      case 'size':      return sizeView();
      case 'recording': return recordView();
      case 'cover':     return coverView();
      case 'describe':  return describeView();
      case 'details':   return detailsView();
      case 'saving':    return savingView();
      case 'done':      return doneView();
      default:          return '';
    }
  }

  function introView() {
    if (!isStudent()) {
      return `
        <div class="st-block">
          <h2 class="st-title">Selling is for students</h2>
          <p class="st-copy">
            Listing needs a <strong>${esc(CONFIG.campus.studentDomain)}</strong>
            address, so buyers know every seller is really on campus.
            You can browse and buy with any account.
          </p>
        </div>`;
    }

    if (!isSupported()) {
      return `
        <div class="st-block">
          <h2 class="st-title">This browser cannot record</h2>
          <p class="st-copy">Open FindOffCampus in Chrome or Safari to list something.</p>
        </div>`;
    }

    return `
      <div class="st-block">
        <h2 class="st-title">Show it, don't describe it</h2>
        <p class="st-copy">
          A ${MAX_SECONDS}-second clip of the actual item. No photos, no stock
          pictures — buyers trust what they can see moving.
        </p>
        <ul class="st-points">
          <li>Good light, steady hands</li>
          <li>Show any damage — it saves an argument later</li>
          <li>No sound is recorded</li>
        </ul>
      </div>

      <!-- Demand, shown at the moment a seller is deciding what to film. This
           is the only place in the app where buyer requests appear, and it is
           on the way INTO the studio for exactly that reason. -->
      <button class="st-demand" data-board>
        <span class="st-demand-text">
          <span class="st-demand-label">See what students want</span>
          <span class="st-demand-sub">Live requests from the last 48 hours</span>
        </span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="m9 5 7 7-7 7"/>
        </svg>
      </button>

      <!-- Wrapped in st-row like every other view's actions. Bare, it stays in
           the scrolling body, where st-primary's flex:1-1-auto makes it grow
           down the column axis and fill the whole screen with gold. -->
      <div class="st-row">
        <button class="st-primary" data-go="size">Choose card size</button>
      </div>
    `;
  }

  function recordView() {
    const ratio = CARD_SIZES.find((c) => c.id === draft.size)?.ratio ?? 1.48;
    return `
      <div class="st-stage">
        <video class="st-preview" autoplay muted playsinline></video>
        <!-- What the card will actually keep. Framing while filming beats
             cropping afterwards, and removes the guesswork. -->
        <div class="st-guide" style="aspect-ratio: 1 / ${ratio}"></div>
        <div class="st-timer"><span data-elapsed>0.0s</span> / ${MAX_SECONDS}s</div>
        <div class="st-progress"><i data-bar></i></div>
      </div>
      <button class="st-record" data-rec aria-label="Start recording"><span></span></button>
      <p class="st-hint" data-rechint>Tap to start</p>
    `;
  }

  function sizeView() {
    const balance = creditBalance();

    return `
      <div class="st-block">
        <h2 class="st-title">How big should it appear?</h2>
        <p class="st-copy">
          Pick this first and the camera will show the exact frame, so you can
          line the item up while filming instead of cropping afterwards.
          You have <strong>${balance}</strong> credits today.
        </p>
      </div>

      <div class="st-sizes">
        ${CARD_SIZES.map((c) => {
          const cost = costOf(c.id);
          const afford = cost <= balance;
          return `
            <button class="st-size ${draft.size === c.id ? 'is-on' : ''} ${afford ? '' : 'is-poor'}"
                    data-size="${c.id}" ${afford ? '' : 'disabled'}>
              <span class="st-size-frame" style="aspect-ratio: 1 / ${c.ratio}"></span>
              <span class="st-size-name">${c.label}</span>
              <span class="st-size-cost">${cost} cr</span>
            </button>`;
        }).join('')}
      </div>

      <div class="st-row">
        <button class="st-ghost" data-go="intro">Back</button>
        <button class="st-primary" data-go="camera">Open camera</button>
      </div>
    `;
  }

  /* --- cover: tap a frame, do not drag a slider -------------------------
     Scrubbing a clip with a range input on a phone is fiddly and usually lands
     on a blurred frame mid-pan. We sample across the clip, score each for
     sharpness, and offer the best few. One tap, and every option is already
     worth using. */
  function coverView() {
    return `
      <div class="st-block">
        <h2 class="st-title">Pick your cover</h2>
        <p class="st-copy">The sharpest moments from your clip. Tap one.</p>
      </div>

      <div class="st-frames" data-frames>
        <div class="st-frames-wait">
          <div class="st-spinner"></div>
          <span>Finding the sharpest frames…</span>
        </div>
      </div>

      <div class="st-row">
        <button class="st-ghost" data-go="camera">Record again</button>
        <button class="st-primary" data-go="describe">Continue</button>
      </div>
    `;
  }

  async function paintCandidates() {
    const host = el.querySelector('[data-frames]');
    if (!host || !media) return;

    const ratio = CARD_SIZES.find((c) => c.id === draft.size)?.ratio ?? 1.48;
    const frames = await candidateFrames(media.video, { ratio });

    if (!frames.length) {
      host.innerHTML = '<p class="st-help">No usable frames in that clip.</p>';
      return;
    }

    draft.posterTime = frames[0].time;

    host.innerHTML = frames.map((f, i) => `
      <button class="st-frame ${i === 0 ? 'is-on' : ''}" data-frame="${f.time}"
              style="aspect-ratio: 1 / ${ratio}">
        <img src="${f.url}" alt="Frame at ${f.time.toFixed(1)}s">
      </button>
    `).join('');
  }

  /* --- one line, commas, no newlines ------------------------------------
     Constraining the input to a single comma-separated line keeps the model
     fast and cheap, and teaches the format without a tutorial. A textarea would
     invite paragraphs, which extract worse and cost more. */
  function describeView() {
    return `
      <div class="st-block">
        <h2 class="st-title">Describe it in one line</h2>
        <p class="st-copy">
          Separate details with commas. We turn it into a table buyers can scan —
          you check it before it goes live.
        </p>
      </div>

      <label class="st-field">
        <input class="st-input" data-desc maxlength="${MAX_DESC}"
               enterkeyhint="go" autocomplete="off"
               placeholder="HP laptop, 8GB RAM, 512 SSD, small scratch on lid, 145k"
               value="${esc(draft.description)}">
        <span class="st-help"><span data-count>0</span>/${MAX_DESC} · commas, one line</span>
      </label>

      <div class="st-row">
        <button class="st-ghost" data-go="cover">Back</button>
        <button class="st-primary" data-extract>Create table</button>
      </div>
      <p class="st-error" data-err hidden></p>
    `;
  }

  function detailsView() {
    const rows = draft.specs.map((r, i) => `
      <div class="st-spec" data-row="${i}">
        <input class="st-spec-k" data-k="${i}" value="${esc(r.label)}" placeholder="Label">
        <input class="st-spec-v" data-v="${i}" value="${esc(r.value)}" placeholder="Value">
        <button class="st-spec-x" data-drop="${i}" aria-label="Remove row">&times;</button>
      </div>`).join('');

    return `
      <div class="st-block">
        <h2 class="st-title">Check the table</h2>
        <p class="st-copy">
          Built from what you wrote. Fix anything wrong — buyers see this, so it
          should be yours, not ours.
        </p>
      </div>

      ${aiState.status === 'error' || aiState.status === 'empty' ? `
        <p class="st-notice ${aiState.status === 'error' ? 'is-bad' : ''}">${esc(aiState.message)}</p>
      ` : ''}

      <!-- The seller's own words stay here, editable, with the builder one tap
           away. Losing the sentence they typed and giving them nothing to retry
           was the worst part of the first version. -->
      <div class="st-field">
        <span class="st-label">Your description</span>
        <div class="st-retry">
          <input class="st-input" data-desc maxlength="${MAX_DESC}" autocomplete="off"
                 value="${esc(draft.description)}"
                 placeholder="HP laptop, 8GB RAM, 512 SSD, 145k">
          <button class="st-retry-go" data-extract-inline aria-label="Rebuild the table">
            ${aiState.status === 'error' ? 'Try again' : 'Make table'}
          </button>
        </div>
      </div>

      <label class="st-field">
        <span class="st-label">Title</span>
        <input class="st-input" data-d="title" maxlength="90" value="${esc(draft.title)}"
               placeholder="What is it?" autocomplete="off">
      </label>

      <label class="st-field">
        <span class="st-label">Price (₦)</span>
        <input class="st-input" data-d="price" type="number" inputmode="numeric" min="0"
               value="${esc(draft.price)}" placeholder="12000" autocomplete="off">
      </label>

      <div class="st-field">
        <span class="st-label">Details</span>
        <div class="st-specs">${rows || '<p class="st-help">No rows yet.</p>'}</div>
        <button class="st-addrow" data-add>+ Add a row</button>
      </div>

      <div class="st-field">
        <span class="st-label">Category</span>
        <div class="st-cat">
          <input class="st-input" data-cat-input autocomplete="off" maxlength="40"
                 placeholder="Type a category — mattress, tutorial, past questions…"
                 value="${esc(draft.categoryLabel ?? draft.category ?? '')}">
          <!-- Suggestions are absolutely positioned over the form. As a block
               in flow they would push everything below them down on every
               keystroke, which is the exact bug we just fixed in the feed. -->
          <div class="st-cat-list" data-cat-list hidden></div>
        </div>
        <p class="st-help" data-cat-help>Pick an existing one where you can — it is how buyers find you.</p>
      </div>

      <div class="st-field">
        <span class="st-label">Condition <span class="st-help">optional</span></span>
        <div class="st-chips">
          ${CONDITIONS.map(([id, label]) => `
            <button class="st-chip ${draft.condition === id ? 'is-on' : ''}" data-cond="${id}">${label}</button>
          `).join('')}
        </div>
      </div>

      <label class="st-field">
        <span class="st-label">Where to collect</span>
        <input class="st-input" data-d="area" maxlength="40" value="${esc(draft.area)}"
               placeholder="Asherifa" autocomplete="off">
      </label>

      ${contactWarning()}

      <div class="st-row">
        <button class="st-ghost" data-go="describe">Back</button>
        <button class="st-primary" data-publish>Publish · ${costOf(draft.size)} cr</button>
      </div>
      <p class="st-error" data-err hidden></p>
    `;
  }

  /** Save the number without leaving the draft, and confirm it stuck. */
  async function saveWhatsapp() {
    const input = el.querySelector('[data-wa]');
    const msg = el.querySelector('[data-wa-msg]');
    if (!input || !msg) return;

    msg.classList.remove('is-bad');
    msg.textContent = 'Saving…';

    try {
      const { stored, display } = await persistWhatsapp(input.value);

      /* Update the cached profile too, or the warning reappears on the next
         render even though the number is saved. */
      const { profile } = account();
      if (profile) profile.whatsapp = stored;

      const warn = el.querySelector('[data-wa-warn]');
      if (warn) {
        warn.classList.add('is-done');
        warn.innerHTML = `<strong>Buyers can reach you on ${esc(display)}</strong>`;
      }
    } catch (err) {
      msg.textContent = err.message;
      msg.classList.add('is-bad');
    }
  }

  /**
   * Turn a failure into something a seller can act on. "Failed to fetch" tells
   * them nothing; "you have used today's limit" tells them to type the rows.
   */
  function plainError(e) {
    const m = String(e?.message ?? e ?? '');

    if (/limit reached/i.test(m)) return 'You have used today\u2019s AI allowance. Add the rows by hand below.';
    if (/not configured/i.test(m)) return 'The AI service is not set up yet. Add the rows by hand below.';
    if (/sign in/i.test(m))        return 'Sign in again to use the table builder.';
    if (/not deployed/i.test(m))   return 'The table builder is not deployed yet. Add the rows by hand below.';
    if (/failed to fetch|networkerror/i.test(m)) return 'Could not reach the table builder. Check your connection and try again.';
    if (/no longer available|NOT_FOUND/i.test(m)) return 'The AI model changed. Add rows by hand for now \u2014 this needs a small update.';

    return m ? `Could not build the table: ${m}` : 'Could not build the table.';
  }

  /* --- extraction ------------------------------------------------------
     Always attempted, never blocking. If the model is slow or down the seller
     publishes their own words and edits the table later — an AI outage must not
     stop the marketplace taking listings. */
  async function extract() {
    const box = el.querySelector('[data-desc]');
    const err = el.querySelector('[data-err]');
    draft.description = (box?.value ?? '').replace(/\s+/g, ' ').trim();

    if (draft.description.length < 4) {
      aiState = { status: 'error', message: 'Write a line about it first.' };
      if (err) { err.textContent = aiState.message; err.hidden = false; }
      else go('details');
      return;
    }

    const btn = el.querySelector('[data-extract]');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Building your table…';
    }
    if (err) err.hidden = true;

    // A skip appears if it takes long enough to notice.
    const skipAfter = setTimeout(() => {
      if (btn && !el.querySelector('[data-skip]')) {
        btn.insertAdjacentHTML('afterend',
          '<button class="st-skip" data-skip>Taking a while — skip and add details later</button>');
      }
    }, 2500);

    try {
      const out = await callFunction('extract-specs', { text: draft.description });

      draft.title = out.title ?? draft.title;
      draft.price = out.price ? String(out.price) : draft.price;
      draft.category = out.category ?? draft.category;
      draft.condition = out.condition ?? null;
      draft.specs = Array.isArray(out.specs) ? out.specs : [];
      draft.specsReviewed = false;

      aiState = draft.specs.length
        ? { status: 'ok', message: '' }
        : { status: 'empty', message: 'Nothing to put in a table yet \u2014 add rows below.' };
    } catch (e) {
      // Never fatal. The seller keeps their words and can retry or type rows.
      draft.specs = [];
      aiState = { status: 'error', message: plainError(e) };
    } finally {
      clearTimeout(skipAfter);
    }

    go('details');
  }

  function savingView() {
    return `
      <div class="st-block st-center">
        <div class="st-ring" data-ring style="--pct:${saveState.pct}">
          <span class="st-ring-num" data-pct>${Math.round(saveState.pct)}%</span>
        </div>
        <h2 class="st-title" data-stage>${esc(saveState.stage || 'Preparing your clip…')}</h2>
        <p class="st-copy" data-savenote>Keep this page open.</p>
      </div>
    `;
  }

  /* Publishing ends with a screen, not a page reload. Reloading told the seller
     nothing and made it look as if the listing had vanished. */
  function doneView() {
    return `
      <div class="st-block st-center">
        <div class="st-tick" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor"
               stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
            <path d="m4 12 6 6L20 6"/>
          </svg>
        </div>
        <h2 class="st-title">It is live</h2>
        <p class="st-copy">
          ${esc(published?.title ?? 'Your listing')} is in the feed now.
          ${published?.cost ? `${published.cost} credits spent — ${published.left} left today.` : ''}
        </p>
      </div>

      <div class="st-row">
        <button class="st-ghost" data-again>List another</button>
        <button class="st-primary" data-view-listing>See it in the feed</button>
      </div>
    `;
  }

  function setStage(stage, pct) {
    saveState = { stage: stage ?? saveState.stage, pct: pct ?? saveState.pct };
    const st = el.querySelector('[data-stage]');
    const pc = el.querySelector('[data-pct]');
    const ring = el.querySelector('[data-ring]');
    if (st) st.textContent = saveState.stage;
    if (pc) pc.textContent = `${Math.round(saveState.pct)}%`;
    if (ring) ring.style.setProperty('--pct', String(saveState.pct));
  }

  /* ------------------------------------------------------------- render -- */

  function render() {
    el.innerHTML = `
      <div class="st-sheet">
        <header class="st-top">
          <button class="st-x" data-close aria-label="Close">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor"
                 stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12"/>
            </svg>
          </button>
          <span class="st-step">${stepLabel()}</span>
        </header>
        <div class="st-body">${view()}</div>
        <div class="st-foot"></div>
      </div>
    `;

    // Every view writes its buttons inline, then they are lifted out of the
    // scroll area into the footer. Sticky positioning kept losing them behind
    // the fold on long screens; a footer row cannot be scrolled away at all.
    const row = el.querySelector('.st-body > .st-row');
    const foot = el.querySelector('.st-foot');
    if (row && foot) foot.appendChild(row);
    if (foot && !foot.children.length) foot.remove();

    afterRender();
  }

  function stepLabel() {
    return { intro: 'Sell', size: 'Card size', recording: 'Record', cover: 'Cover',
             describe: 'Describe', details: 'Details', saving: 'Publishing',
             done: 'Published' }[step] ?? '';
  }

  async function afterRender() {
    if (step === 'recording') await startCamera();
    if (step === 'cover')     await paintCandidates();
    if (step === 'describe')  el.querySelector('[data-desc]')?.focus();
  }

  /* ------------------------------------------------------------ camera -- */

  async function startCamera() {
    const preview = el.querySelector('.st-preview');
    try {
      stream = await openCamera();
      preview.srcObject = stream;
    } catch {
      el.querySelector('.st-hint').textContent =
        'Camera blocked. Allow camera access in your browser settings.';
    }
  }

  function beginRecording() {
    const bar = el.querySelector('[data-bar]');
    const elapsed = el.querySelector('[data-elapsed]');
    const btn = el.querySelector('[data-rec]');
    const hint = el.querySelector('[data-rechint]');

    btn.classList.add('is-live');
    hint.textContent = 'Tap to stop';

    const rec = record(stream, (ms) => {
      const pct = (ms / (MAX_SECONDS * 1000)) * 100;
      bar.style.width = `${pct}%`;
      elapsed.textContent = `${(ms / 1000).toFixed(1)}s`;
    });

    btn.onclick = () => rec.stop();

    rec.done.then(async ({ blob, mime, ms }) => {
      clip = { blob, mime, ms };
      closeCamera(stream);
      stream = null;

      // Hand the recorder's own timing over: the element cannot always work
      // out a duration for a stream it received live.
      media = await loadVideo(blob, ms);
      draft.posterTime = Math.min(0.5, (media.duration || 1) / 3);

      go('cover');
    }).catch((e) => {
      // Too short, or nothing usable captured. Say so and stay put rather than
      // carrying an unusable clip forward.
      btn.classList.remove('is-live');
      btn.onclick = () => beginRecording();
      bar.style.width = '0%';
      hint.textContent = e.message || 'That recording did not work. Try again.';
      hint.classList.add('is-bad');
    });
  }

  /* ------------------------------------------------------------ review -- */

  /* ------------------------------------------------------------ publish -- */

  async function publish() {
    const err = el.querySelector('[data-err]');
    const show = (m) => { if (err) { err.textContent = m; err.hidden = false; } };

    if (!draft.title.trim() || draft.title.trim().length < 3) return show('Give it a title.');
    if (!draft.price || Number(draft.price) < 0) return show('Add a price.');
    if (!clip?.blob?.size) return show('No clip recorded. Go back and record one.');

    saveState = { stage: 'Cutting your cover image…', pct: 4 };
    go('saving');

    try {
      const ratio = CARD_SIZES.find((c) => c.id === draft.size).ratio;

      const poster = await posterAt(media.video, draft.posterTime, { width: 360, ratio });
      setStage('Preparing to upload…', 16);

      draft.specsReviewed = draft.specs.length > 0;
      const before = creditBalance();

      const { uploadListing } = await import('./upload.js');
      const row = await uploadListing({
        clip, poster, draft, user: account().user,
        onStage: (stage) => setStage(stage),
        // The video is the long pole, so it owns most of the bar.
        onProgress: (f) => setStage(null, 16 + f * 70),
      });

      setStage('Done', 100);

      published = {
        id: row?.id,
        title: draft.title.trim(),
        cost: costOf(draft.size),
        left: Math.max(0, before - costOf(draft.size)),
      };

      go('done');
      window.dispatchEvent(new CustomEvent('listing:published', { detail: published }));
    } catch (e) {
      step = 'details';
      render();
      requestAnimationFrame(() => {
        const e2 = el.querySelector('[data-err]');
        if (e2) {
          e2.textContent = e.message || 'Could not publish.';
          e2.hidden = false;
          e2.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      });
    }
  }

  /* -------------------------------------------------------------- flow -- */

  function go(next) { step = next; render(); }

  el.addEventListener('click', async (e) => {
    if (e.target.closest('[data-close]')) return close();

    /* The demand board sits ON TOP of the studio rather than replacing it —
       a seller reads what people are asking for and carries straight on into
       recording, without losing the step they were on.
     *
     * Imported on demand, not at boot. A static import here put `board.js` and
     * `requests.js` into the module graph that every visitor must download and
     * evaluate before the feed can render — measured, that alone pushed first
     * tile on a throttled phone from 4.5s to 9.9s, because an ES module graph
     * blocks execution until the deepest chain resolves. Almost nobody who
     * opens the app taps Sell, and nobody at all taps this button before the
     * studio is already on screen. */
    if (e.target.closest('[data-board]')) {
      if (!board) {
        const { mountBoard } = await import('../feed/board.js');
        board = mountBoard(host);
      }
      return board.open();
    }

    const goBtn = e.target.closest('[data-go]');
    if (goBtn) {
      const dest = goBtn.dataset.go;
      return go(dest === 'camera' ? 'recording' : dest);
    }

    if (e.target.closest('[data-rec]')) return beginRecording();

    const frame = e.target.closest('[data-frame]');
    if (frame) {
      draft.posterTime = Number(frame.dataset.frame);
      el.querySelectorAll('[data-frame]').forEach((b) => b.classList.toggle('is-on', b === frame));
      return;
    }

    const size = e.target.closest('[data-size]');
    if (size && !size.disabled) {
      draft.size = size.dataset.size;
      el.querySelectorAll('[data-size]').forEach((b) => b.classList.toggle('is-on', b === size));
      const btn = el.querySelector('[data-publish]');
      if (btn) btn.textContent = `Publish · ${costOf(draft.size)} cr`;
      return;
    }

    const cat = e.target.closest('[data-cat]');
    if (cat) {
      setCategory(cat.dataset.cat, cat.dataset.label || cat.textContent.trim());
      return;
    }

    const cond = e.target.closest('[data-cond]');
    if (cond) {
      draft.condition = cond.dataset.cond;
      el.querySelectorAll('[data-cond]').forEach((b) => b.classList.toggle('is-on', b === cond));
      return;
    }

    if (e.target.closest('[data-extract]')) return extract();

    // Same builder, run from the details screen after a failure or an edit.
    const again = e.target.closest('[data-extract-inline]');
    if (again) {
      again.disabled = true;
      again.textContent = 'Building…';
      return extract();
    }

    // Skipping keeps the description and goes on with an empty table.
    if (e.target.closest('[data-skip]')) {
      draft.specs = [];
      return go('details');
    }

    const drop = e.target.closest('[data-drop]');
    if (drop) {
      draft.specs.splice(Number(drop.dataset.drop), 1);
      return go('details');
    }

    if (e.target.closest('[data-add]')) {
      draft.specs.push({ label: '', value: '' });
      return go('details');
    }

    if (e.target.closest('[data-wa-save]')) return saveWhatsapp();
    if (e.target.closest('[data-publish]')) return publish();

    if (e.target.closest('[data-again]')) {
      clip = null;
      media?.release?.();
      media = null;
      draft.description = '';
      draft.specs = [];
      draft.title = '';
      draft.price = '';
      aiState = { status: 'idle', message: '' };
      return go('size');
    }

    if (e.target.closest('[data-view-listing]')) {
      close();
      if (published?.id) location.hash = `#listing/${published.id}`;
      return;
    }
  });

  el.addEventListener('input', (e) => {
    const f = e.target.dataset?.d;
    if (f) draft[f] = e.target.value;

    if (e.target.dataset?.k !== undefined) draft.specs[Number(e.target.dataset.k)].label = e.target.value;
    if (e.target.dataset?.v !== undefined) draft.specs[Number(e.target.dataset.v)].value = e.target.value;

    const desc = e.target.closest('[data-desc]');
    if (desc) {
      draft.description = desc.value;
      const c = el.querySelector('[data-count]');
      if (c) c.textContent = String(desc.value.length);
    }
  });

  // One line means one line: Enter submits rather than inserting a break.
  el.addEventListener('keydown', (e) => {
    if (e.target.closest('[data-desc]') && e.key === 'Enter') {
      e.preventDefault();
      extract();
    }

    // Enter in the category box takes the first suggestion if there is one,
    // otherwise commits what they typed. Nobody should have to reach for the
    // mouse to accept the obvious answer.
    if (e.target.closest('[data-cat-input]') && e.key === 'Enter') {
      e.preventDefault();
      const first = el.querySelector('[data-cat-list] [data-cat]');
      if (first) setCategory(first.dataset.cat, first.dataset.label);
      else commitTypedCategory();
    }

    if (e.target.closest('[data-cat-input]') && e.key === 'Escape') {
      hideSuggestions();
    }
  });

  /* -------------------------------------------------------- category -- */

  let catTimer = null;

  function hideSuggestions() {
    const list = el.querySelector('[data-cat-list]');
    if (list) { list.hidden = true; list.innerHTML = ''; }
  }

  function setCategory(slug, label) {
    draft.category = slug;
    draft.categoryLabel = label ?? slug;
    const input = el.querySelector('[data-cat-input]');
    if (input) input.value = draft.categoryLabel;
    hideSuggestions();
    const help = el.querySelector('[data-cat-help]');
    if (help) help.textContent = `Listing under “${draft.categoryLabel}”.`;
  }

  /* What the seller typed, when none of the suggestions fit. The slug is
     normalised with the same rules the database uses, so the two cannot
     disagree about what counts as the same category. */
  function commitTypedCategory() {
    const input = el.querySelector('[data-cat-input]');
    const raw = input?.value ?? '';
    const slug = normaliseCategory(raw);
    if (!slug) { setCategory('other', 'Other'); return; }
    setCategory(slug, labelOfCategory(raw));
  }

  async function refreshSuggestions(q) {
    const list = el.querySelector('[data-cat-list]');
    if (!list) return;

    const rows = await suggestCategories(q, { limit: 6 });
    const slug = normaliseCategory(q);
    const exact = rows.some((r) => r.slug === slug);

    const items = rows.map((r) => `
      <button class="st-cat-item" data-cat="${esc(r.slug)}" data-label="${esc(r.label)}">
        <span>${esc(r.label)}</span>
        ${r.active_count > 0 ? `<em>${r.active_count}</em>` : ''}
      </button>`).join('');

    /* Offering "create X" only when nothing matches is deliberate. Showing it
       alongside a perfectly good existing category is how you end up with the
       duplicate the autocomplete exists to prevent. */
    const create = (!exact && slug)
      ? `<button class="st-cat-item is-new" data-cat="${esc(slug)}" data-label="${esc(labelOfCategory(q))}">
           Use “${esc(labelOfCategory(q))}” as a new category
         </button>`
      : '';

    list.innerHTML = items + create;
    list.hidden = !list.innerHTML;
  }

  el.addEventListener('input', (e) => {
    if (!e.target.closest('[data-cat-input]')) return;
    const q = e.target.value;
    clearTimeout(catTimer);
    // Short debounce: this one IS a network round trip, unlike the feed search.
    catTimer = setTimeout(() => refreshSuggestions(q), 160);
  });

  el.addEventListener('focusin', (e) => {
    if (e.target.closest('[data-cat-input]')) refreshSuggestions(e.target.value);
  });

  // Committing on blur means a seller who types a category and taps straight on
  // Publish still gets the category they typed.
  el.addEventListener('focusout', (e) => {
    if (!e.target.closest('[data-cat-input]')) return;
    setTimeout(() => {
      if (el.contains(document.activeElement)
          && document.activeElement.closest('[data-cat-list]')) return;
      commitTypedCategory();
    }, 120);
  });

  /* ------------------------------------------------------------- open -- */

  async function open() {
    step = 'intro';
    el.hidden = false;
    render();
    requestAnimationFrame(() => el.classList.add('is-open'));

    if (!Object.keys(prices).length) {
      try {
        const rows = await select('credit_prices', { select: 'key,cost' });
        prices = Object.fromEntries(rows.map((r) => [r.key, r.cost]));
      } catch { /* costs render as 0; publishing still checks server-side */ }
    }
  }

  function close() {
    el.classList.remove('is-open');
    closeCamera(stream);
    stream = null;
    media?.release?.();
    media = null;
    clip = null;
    setTimeout(() => { el.hidden = true; el.innerHTML = ''; }, 220);
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el.hidden) close();
  });

  return { open, close };
}
