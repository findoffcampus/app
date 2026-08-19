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
import { loadVideo, posterAt, spriteSheet, suggestCardSize, seek } from './frames.js';
import { select } from '../core/supabase.js';
import { isStudent, creditBalance, account } from '../core/auth.js';
import { CONFIG } from '../core/config.js';

const CARD_SIZES = [
  { id: 'short',    label: 'Short',    ratio: 1.0,  priceKey: 'listing_short' },
  { id: 'medium',   label: 'Medium',   ratio: 1.2,  priceKey: 'listing_medium' },
  { id: 'tall',     label: 'Tall',     ratio: 1.48, priceKey: 'listing_tall' },
  { id: 'featured', label: 'Featured', ratio: 1.8,  priceKey: 'listing_featured' },
];

const CATEGORIES = [
  ['electronics', 'Electronics'], ['appliances', 'Appliances'],
  ['furniture', 'Furniture'], ['books', 'Books'],
  ['fashion', 'Fashion'], ['other', 'Other'],
];

const CONDITIONS = [
  ['new', 'New'], ['fairly_used', 'Fairly used'], ['used', 'Used'],
];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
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

  const draft = {
    posterTime: 0.5,
    focusY: 0.42,
    size: 'tall',
    category: 'electronics',
    condition: 'fairly_used',
    title: '',
    price: '',
    area: '',
  };

  const costOf = (sizeId) =>
    prices[CARD_SIZES.find((s) => s.id === sizeId)?.priceKey] ?? 0;

  /* -------------------------------------------------------------- views -- */

  function view() {
    switch (step) {
      case 'intro':     return introView();
      case 'recording': return recordView();
      case 'review':    return reviewView();
      case 'size':      return sizeView();
      case 'details':   return detailsView();
      case 'saving':    return savingView();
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
      <button class="st-primary" data-go="camera">Open camera</button>
    `;
  }

  function recordView() {
    return `
      <div class="st-stage">
        <video class="st-preview" autoplay muted playsinline></video>
        <div class="st-timer"><span data-elapsed>0.0s</span> / ${MAX_SECONDS}s</div>
        <div class="st-progress"><i data-bar></i></div>
      </div>
      <button class="st-record" data-rec aria-label="Start recording"><span></span></button>
      <p class="st-hint" data-rechint>Tap to start</p>
    `;
  }

  function reviewView() {
    const dur = media?.video?.duration ?? 0;
    return `
      <div class="st-stage">
        <canvas class="st-canvas" data-canvas></canvas>
      </div>

      <label class="st-field">
        <span class="st-label">Cover frame</span>
        <input type="range" class="st-range" data-scrub
               min="0" max="${Math.max(0.1, dur - 0.1)}" step="0.05" value="${draft.posterTime}">
      </label>

      <label class="st-field">
        <span class="st-label">What to keep in frame</span>
        <input type="range" class="st-range" data-focus min="0" max="1" step="0.02" value="${draft.focusY}">
        <span class="st-help">Cards crop to fit. Slide to choose which part survives.</span>
      </label>

      <div class="st-row">
        <button class="st-ghost" data-go="camera">Record again</button>
        <button class="st-primary" data-go="size">Continue</button>
      </div>
    `;
  }

  function sizeView() {
    const balance = creditBalance();
    const suggested = media ? suggestCardSize(media.video) : 'tall';

    return `
      <div class="st-block">
        <h2 class="st-title">How big should it appear?</h2>
        <p class="st-copy">
          Bigger cards take more of the feed, so they cost more.
          You have <strong>${balance}</strong> credits today.
        </p>
      </div>

      <div class="st-sizes">
        ${CARD_SIZES.map((s) => {
          const cost = costOf(s.id);
          const afford = cost <= balance;
          return `
            <button class="st-size ${draft.size === s.id ? 'is-on' : ''} ${afford ? '' : 'is-poor'}"
                    data-size="${s.id}" ${afford ? '' : 'disabled'}>
              <span class="st-size-frame" style="aspect-ratio: 1 / ${s.ratio}">
                <canvas data-thumb="${s.id}"></canvas>
              </span>
              <span class="st-size-name">${s.label}</span>
              <span class="st-size-cost">${cost} cr</span>
              ${s.id === suggested ? '<span class="st-size-tip">Suits your clip</span>' : ''}
            </button>`;
        }).join('')}
      </div>

      <div class="st-row">
        <button class="st-ghost" data-go="review">Back</button>
        <button class="st-primary" data-go="details">Continue</button>
      </div>
    `;
  }

  function detailsView() {
    return `
      <div class="st-block">
        <h2 class="st-title">What is it?</h2>
      </div>

      <label class="st-field">
        <span class="st-label">Title</span>
        <input class="st-input" data-d="title" maxlength="90" value="${esc(draft.title)}"
               placeholder="Mattress 6x6, fairly used" autocomplete="off">
      </label>

      <label class="st-field">
        <span class="st-label">Price (₦)</span>
        <input class="st-input" data-d="price" type="number" inputmode="numeric" min="0"
               value="${esc(draft.price)}" placeholder="12000" autocomplete="off">
      </label>

      <div class="st-field">
        <span class="st-label">Category</span>
        <div class="st-chips">
          ${CATEGORIES.map(([id, label]) => `
            <button class="st-chip ${draft.category === id ? 'is-on' : ''}" data-cat="${id}">${label}</button>
          `).join('')}
        </div>
      </div>

      <div class="st-field">
        <span class="st-label">Condition</span>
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

      <div class="st-row">
        <button class="st-ghost" data-go="size">Back</button>
        <button class="st-primary" data-publish>Publish · ${costOf(draft.size)} cr</button>
      </div>
      <p class="st-error" data-err hidden></p>
    `;
  }

  function savingView() {
    return `
      <div class="st-block st-center">
        <div class="st-spinner" aria-hidden="true"></div>
        <h2 class="st-title" data-savetitle>Preparing your clip…</h2>
        <p class="st-copy" data-savenote>Cutting the cover image on your phone, so it loads fast for buyers.</p>
      </div>
    `;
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
      </div>
    `;
    afterRender();
  }

  function stepLabel() {
    return { intro: 'Sell', recording: 'Record', review: 'Cover',
             size: 'Card size', details: 'Details', saving: 'Publishing' }[step] ?? '';
  }

  async function afterRender() {
    if (step === 'recording') await startCamera();
    if (step === 'review')    await paintReview();
    if (step === 'size')      await paintSizes();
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

      media = await loadVideo(blob);
      draft.posterTime = Math.min(0.5, (media.video.duration || 1) / 3);
      draft.size = suggestCardSize(media.video);

      go('review');
    });
  }

  /* ------------------------------------------------------------ review -- */

  async function paintReview() {
    const canvas = el.querySelector('[data-canvas]');
    const ratio = CARD_SIZES.find((s) => s.id === draft.size)?.ratio ?? 1.48;

    canvas.width = 360;
    canvas.height = Math.round(360 * ratio);

    await drawFrame(canvas, draft.posterTime, draft.focusY);

    el.querySelector('[data-scrub]')?.addEventListener('input', async (e) => {
      draft.posterTime = Number(e.target.value);
      await drawFrame(canvas, draft.posterTime, draft.focusY);
    });

    el.querySelector('[data-focus]')?.addEventListener('input', async (e) => {
      draft.focusY = Number(e.target.value);
      await drawFrame(canvas, draft.posterTime, draft.focusY);
    });
  }

  async function drawFrame(canvas, t, focusY) {
    if (!media) return;
    await seek(media.video, t);

    const v = media.video;
    const ctx = canvas.getContext('2d', { alpha: false });
    const scale = Math.max(canvas.width / v.videoWidth, canvas.height / v.videoHeight);
    const dw = v.videoWidth * scale;
    const dh = v.videoHeight * scale;

    ctx.drawImage(v, (canvas.width - dw) / 2, (canvas.height - dh) * focusY, dw, dh);
  }

  /** Draw the chosen frame into each size, so the choice is shown not described. */
  async function paintSizes() {
    for (const s of CARD_SIZES) {
      const c = el.querySelector(`[data-thumb="${s.id}"]`);
      if (!c) continue;
      c.width = 150;
      c.height = Math.round(150 * s.ratio);
      await drawFrame(c, draft.posterTime, draft.focusY);
    }
  }

  /* ------------------------------------------------------------ publish -- */

  async function publish() {
    const err = el.querySelector('[data-err]');
    const show = (m) => { err.textContent = m; err.hidden = false; };

    if (!draft.title.trim() || draft.title.trim().length < 3) return show('Give it a title.');
    if (!draft.price || Number(draft.price) < 0) return show('Add a price.');

    go('saving');

    try {
      const ratio = CARD_SIZES.find((s) => s.id === draft.size).ratio;
      const poster = await posterAt(media.video, draft.posterTime, { width: 360, ratio });
      const sprite = await spriteSheet(media.video, { ratio });

      const note = el.querySelector('[data-savenote]');
      if (note) {
        note.textContent =
          `Cover ${(poster.blob.size / 1024).toFixed(0)} KB · preview ` +
          `${(sprite.blob.size / 1024).toFixed(0)} KB · clip ` +
          `${(clip.blob.size / 1048576).toFixed(1)} MB`;
      }

      const { uploadListing } = await import('./upload.js');
      await uploadListing({ clip, poster, sprite, draft, user: account().user });

      go('intro');
      close();
      window.dispatchEvent(new CustomEvent('listing:published'));
    } catch (e) {
      step = 'details';
      render();
      requestAnimationFrame(() => {
        const e2 = el.querySelector('[data-err]');
        if (e2) { e2.textContent = e.message || 'Could not publish.'; e2.hidden = false; }
      });
    }
  }

  /* -------------------------------------------------------------- flow -- */

  function go(next) { step = next; render(); }

  el.addEventListener('click', (e) => {
    if (e.target.closest('[data-close]')) return close();

    const goBtn = e.target.closest('[data-go]');
    if (goBtn) {
      const dest = goBtn.dataset.go;
      return go(dest === 'camera' ? 'recording' : dest);
    }

    if (e.target.closest('[data-rec]')) return beginRecording();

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
      draft.category = cat.dataset.cat;
      el.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('is-on', b === cat));
      return;
    }

    const cond = e.target.closest('[data-cond]');
    if (cond) {
      draft.condition = cond.dataset.cond;
      el.querySelectorAll('[data-cond]').forEach((b) => b.classList.toggle('is-on', b === cond));
      return;
    }

    if (e.target.closest('[data-publish]')) publish();
  });

  el.addEventListener('input', (e) => {
    const f = e.target.dataset?.d;
    if (f) draft[f] = e.target.value;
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
