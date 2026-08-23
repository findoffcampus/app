/**
 * Partners — the billboard rotation.
 *
 * ONE SLOT, MANY PARTNERS, SHOWN ONE AT A TIME.
 *
 * The design question this screen answers: with several tutorial centres sharing
 * a single feed slot, how does a student know which one they are looking at?
 *
 * The answer is that the slot is never a montage. It plays ONE partner's video
 * at a time and carries that partner's name and that partner's call to action
 * while it plays — so the card is unambiguous at every moment, and the next
 * partner gets the same undivided card a scroll later. Dropping the CTA
 * entirely would have solved the ambiguity by making the slot worthless to the
 * people who gave us access to their students.
 *
 * That is why `link_url` and `link_label` are per partner and required-ish here:
 * a partner in the rotation without a destination is a partner getting nothing.
 *
 * EQUAL SHARE IS VISIBLE ON THIS SCREEN. The impression counter is shown next
 * to every partner, because the promise made to them — everyone gets the same
 * share — is only worth something if it can be checked.
 */

import { select, insert, update, remove } from '../../app/js/core/supabase.js';
import { callFunction } from '../../app/js/studio/upload.js';
import { tusUpload } from '../../app/js/studio/tus.js';
import { transcodeForFeed, MAX_SECONDS, OUT_WIDTH, OUT_HEIGHT } from './transcode.js';
import { act, refreshOverview, toast } from './admin.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

export function mountPartners(host) {
  host.innerHTML = `
    <div class="ad-bar">
      <button class="ad-btn ad-btn-primary" data-new>Add a partner</button>
      <button class="ad-btn" data-refresh>Refresh</button>
    </div>

    <form class="ad-form" data-form hidden>
      <h3>New partner</h3>

      <label class="ad-label">Name
        <input class="ad-input" name="name" maxlength="60" required
               placeholder="e.g. Bright Minds Tutorial">
      </label>

      <label class="ad-label">Tagline <span>optional, shown under the name</span>
        <input class="ad-input" name="tagline" maxlength="120"
               placeholder="JAMB &amp; Post-UTME coaching, Road 7">
      </label>

      <label class="ad-label">Where the button sends students
        <input class="ad-input" name="link_url" type="url"
               placeholder="https://wa.me/234...">
      </label>

      <label class="ad-label">Button text
        <input class="ad-input" name="link_label" maxlength="24" value="Message them">
      </label>

      <label class="ad-label">Share weight <span>leave at 1 for an equal share</span>
        <input class="ad-input" name="weight" type="number" min="1" max="10" value="1">
      </label>

      <label class="ad-label">Video
        <span>any file — trimmed to ${MAX_SECONDS}s, cropped to portrait, sound removed</span>
        <input class="ad-input" name="video" type="file" accept="video/*" required>
      </label>

      <!-- The escape hatch. Re-encoding needs the browser to be able to DECODE
           the file, and it cannot always (H.265 off an iPhone, mainly). Being
           unable to add a partner at all is worse than uploading one unshaped
           video, but the default is off and it says what it costs. -->
      <label class="ad-check">
        <input type="checkbox" name="raw">
        <span>Upload as-is if re-encoding fails
          <em>keeps original length, size and sound — only use if you have to</em>
        </span>
      </label>

      <p class="ad-note" data-stage hidden></p>

      <div class="ad-form-actions">
        <button class="ad-btn ad-btn-primary" data-save type="submit">Add partner</button>
        <button class="ad-btn" data-cancel type="button">Cancel</button>
      </div>
    </form>

    <div data-rows><p class="ad-empty">Loading…</p></div>
  `;

  const form = host.querySelector('[data-form]');
  const rowsEl = host.querySelector('[data-rows]');

  async function load() {
    let rows;
    try {
      rows = await select('partners', { select: '*', order: 'created_at.desc' });
    } catch (err) {
      rowsEl.innerHTML = `<p class="ad-empty">Could not load — ${esc(err.message)}</p>`;
      return;
    }

    if (!rows.length) {
      rowsEl.innerHTML = `
        <p class="ad-empty">No partners yet. The billboard slot stays empty and the
        feed shows ordinary listings in its place.</p>`;
      return;
    }

    // Share of impressions so far, so "everyone gets the same" is checkable
    // rather than asserted.
    const total = rows.reduce((n, r) => n + Number(r.impression_count || 0), 0);

    rowsEl.innerHTML = rows.map((p) => {
      const share = total > 0
        ? `${((Number(p.impression_count) / total) * 100).toFixed(1)}%`
        : '—';
      const ctr = p.impression_count > 0
        ? `${((p.click_count / p.impression_count) * 100).toFixed(1)}%`
        : '—';

      return `
        <article class="ad-row${p.active ? '' : ' is-off'}" data-id="${esc(p.id)}">
          <div class="ad-row-main">
            <div class="ad-row-title">
              <strong>${esc(p.name)}</strong>
              ${p.active ? '' : '<span class="ad-pill ad-pill-removed">paused</span>'}
              ${p.link_url ? '' : '<span class="ad-pill ad-pill-full">no link</span>'}
            </div>
            <div class="ad-row-sub">
              ${esc(p.tagline ?? '')}
              ${p.link_url ? ` · ${esc(p.link_label)} → ${esc(p.link_url)}` : ''}
            </div>
          </div>

          <div class="ad-metrics">
            <span><em>${p.impression_count}</em> shown</span>
            <span title="Share of all partner impressions"><em>${share}</em> share</span>
            <span><em>${p.click_count}</em> taps</span>
            <span title="Taps per impression"><em>${ctr}</em> rate</span>
            <span>weight <em>${p.weight}</em></span>
          </div>

          <div class="ad-actions">
            <button class="ad-btn" data-do="toggle">${p.active ? 'Pause' : 'Activate'}</button>
            <button class="ad-btn" data-do="weight">Weight…</button>
            <button class="ad-btn ad-btn-danger" data-do="delete">Remove</button>
          </div>
        </article>`;
    }).join('');
  }

  /* ------------------------------------------------------------- create -- */

  async function create(e) {
    e.preventDefault();
    const data = new FormData(form);
    const file = data.get('video');

    if (!file || !file.size) { toast('Choose a video first', true); return; }

    const stage = host.querySelector('[data-stage]');
    const save = host.querySelector('[data-save]');
    const say = (m) => { stage.hidden = false; stage.textContent = m; };

    save.disabled = true;

    try {
      /* Re-encode first.
         A partner hands us a finished advert — any length, any resolution,
         with a soundtrack. A seller's clip is constrained at the camera and
         this is the only equivalent for a file: it is played through a canvas
         and re-recorded to the same 20s / 720x1280 / 1.2Mbps / no-audio shape,
         so a partner card cannot be heavier or louder than the listings around
         it. Runs in real time, hence the progress. */
      say('Preparing the video…');

      let blob;
      try {
        const shaped = await transcodeForFeed(file, (f) => {
          say(`Preparing the video… ${Math.round(f * 100)}%`);
        });
        blob = shaped.blob;
        say(`Trimmed to ${Math.round(shaped.seconds)}s at `
          + `${OUT_WIDTH}x${OUT_HEIGHT}, sound removed.`);
      } catch (err) {
        if (!data.get('raw')) throw err;
        blob = file;
        say(`Re-encode failed (${err.message}) — uploading the original unshaped.`);
        toast('Uploaded as-is: not trimmed, not muted', true);
      }

      // Same path a seller's video takes: the Bunny key stays in the Edge
      // Function and the browser only ever gets a scoped upload target.
      say('Creating the video slot…');
      const { videoId, tus } = await callFunction('create-upload', {
        title: `Partner — ${data.get('name')}`,
        contentType: blob.type || 'video/mp4',
      });

      say('Uploading…');
      await tusUpload({
        endpoint: tus.endpoint,
        headers: tus.headers,
        blob,
        metadata: { filetype: blob.type || 'video/mp4', title: String(data.get('name')) },
        onProgress: (p) => say(`Uploading… ${Math.round(p * 100)}%`),
      });

      say('Checking it encoded…');
      const check = await callFunction('check-video', { videoId });
      if (!check.ok) throw new Error(check.reason ?? 'The video did not encode.');

      say('Saving…');
      await insert('partners', [{
        name: String(data.get('name')).trim(),
        tagline: String(data.get('tagline') || '').trim() || null,
        link_url: String(data.get('link_url') || '').trim() || null,
        link_label: String(data.get('link_label') || 'Message them').trim(),
        weight: Number(data.get('weight')) || 1,
        media_id: videoId,
        media_provider: 'bunny',
      }]);

      toast('Partner added');
      form.reset();
      form.hidden = true;
      stage.hidden = true;
      await load();
      await refreshOverview();
    } catch (err) {
      console.error(err);
      say(`Failed — ${err.message}`);
      toast(`Could not add partner — ${err.message}`, true);
    } finally {
      save.disabled = false;
    }
  }

  /* ------------------------------------------------------------ actions -- */

  async function onAction(id, what) {
    if (what === 'toggle') {
      const row = (await select('partners', {
        select: 'active', filters: [`id=eq.${id}`], limit: 1,
      }))[0];
      await act(row?.active ? 'Paused' : 'Activated',
        () => update('partners', [`id=eq.${id}`], { active: !row?.active }));
    } else if (what === 'weight') {
      const next = prompt(
        'Share weight.\n\n'
        + '1 means an equal share with every other partner. 2 means shown twice '
        + 'as often. Only raise it for someone who is paying for the difference.',
        '1',
      );
      if (next === null) return;
      const n = Number(next);
      if (!Number.isFinite(n) || n < 1 || n > 10) { toast('Weight must be 1–10', true); return; }
      await act('Weight updated', () => update('partners', [`id=eq.${id}`], { weight: n }));
    } else if (what === 'delete') {
      if (!confirm('Remove this partner from the rotation?\n\nTheir video stays on '
                 + 'Bunny — delete it from the Media tab if it is not needed.')) return;
      await act('Removed', () => remove('partners', [`id=eq.${id}`]));
    }
    await load();
    await refreshOverview();
  }

  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-new]')) { form.hidden = false; return; }
    if (e.target.closest('[data-cancel]')) { form.hidden = true; return; }
    if (e.target.closest('[data-refresh]')) { load(); return; }

    const btn = e.target.closest('[data-do]');
    if (!btn) return;
    const id = btn.closest('[data-id]')?.dataset.id;
    if (id) onAction(id, btn.dataset.do).catch(() => {});
  });

  form.addEventListener('submit', create);

  load();
  return {};
}
