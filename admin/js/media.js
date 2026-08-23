/**
 * Media — the Bunny purge queue.
 *
 * This screen exists so storage cost is something you can look at rather than
 * something you discover on an invoice. It shows what is queued for deletion,
 * what has failed to delete, and what a sweep would do if you ran it now.
 *
 * THE DRY RUN IS THE POINT. `sweep_listings(true)` returns exactly what a real
 * sweep would touch without touching it, so a retention rule can be checked
 * against real data before it deletes anyone's video. A purge you cannot
 * preview is a purge you find out about from a seller.
 *
 * Nothing here talks to Bunny. The browser cannot hold that key, so this queues
 * work and reports on it; a worker with the key drains the queue and confirms.
 * A row still sitting here with attempts above zero is the visible form of "we
 * think this is deleted but we are still paying for it".
 */

import { rpc, select } from '../../app/js/core/supabase.js';
import { act, refreshOverview } from './admin.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const ago = (iso) => {
  if (!iso) return '—';
  const h = Math.round((Date.now() - new Date(iso)) / 3_600_000);
  return h < 24 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
};

export function mountMedia(host) {
  host.innerHTML = `
    <div class="ad-bar">
      <button class="ad-btn" data-dry>Preview what a sweep would do</button>
      <button class="ad-btn ad-btn-danger" data-run>Run the sweep</button>
      <button class="ad-btn" data-refresh>Refresh</button>
    </div>

    <div class="ad-preview" data-preview hidden></div>

    <h3 class="ad-h">Waiting to be deleted from Bunny</h3>
    <div data-queue><p class="ad-empty">Loading…</p></div>
  `;

  const queueEl = host.querySelector('[data-queue]');
  const previewEl = host.querySelector('[data-preview]');

  async function load() {
    let rows;
    try {
      rows = await select('media_purge_queue', {
        select: '*',
        filters: ['purged_at=is.null'],
        order: 'queued_at.asc',
        limit: 200,
      });
    } catch (err) {
      queueEl.innerHTML = `<p class="ad-empty">Could not load — ${esc(err.message)}</p>`;
      return;
    }

    if (!rows.length) {
      queueEl.innerHTML = '<p class="ad-empty">Nothing waiting. Storage is up to date.</p>';
      return;
    }

    queueEl.innerHTML = rows.map((q) => `
      <article class="ad-row${q.attempts > 0 ? ' is-alarm' : ''}">
        <div class="ad-row-main">
          <div class="ad-row-title">
            <strong>${esc(q.media_id)}</strong>
            <span class="ad-pill ad-pill-${esc(q.reason)}">${esc(q.reason)}</span>
            ${q.attempts > 0 ? `<span class="ad-pill ad-pill-full">${q.attempts} failed</span>` : ''}
          </div>
          <div class="ad-row-sub">
            queued ${ago(q.queued_at)}
            ${q.last_error ? ` · ${esc(q.last_error)}` : ''}
          </div>
        </div>
      </article>`).join('');
  }

  async function sweep(dry) {
    if (!dry && !confirm(
      'Run the sweep for real?\n\n'
      + 'Listings past their week come out of the feed, and videos past their '
      + 'fortnight are queued for deletion from Bunny.\n\n'
      + 'Preview first if you have not.',
    )) return;

    const rows = await act(dry ? 'Preview ready' : 'Sweep run',
      () => rpc('sweep_listings', { p_dry_run: dry }));

    const unlisted = (rows ?? []).filter((r) => r.action === 'unlisted');
    const purge = (rows ?? []).filter((r) => r.action === 'queued_purge');

    previewEl.hidden = false;
    previewEl.innerHTML = `
      <p><strong>${dry ? 'Would' : 'Did'}</strong>:
         drop <strong>${unlisted.length}</strong> listing(s) out of the feed,
         and queue <strong>${purge.length}</strong> video(s) for deletion.</p>
      ${purge.length ? `<ul>${purge.slice(0, 30)
        .map((r) => `<li>${esc(r.media_id)}</li>`).join('')}</ul>` : ''}
      ${purge.length > 30 ? `<p>…and ${purge.length - 30} more.</p>` : ''}
    `;

    if (!dry) { await load(); await refreshOverview(); }
  }

  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-dry]')) { sweep(true).catch(() => {}); return; }
    if (e.target.closest('[data-run]')) { sweep(false).catch(() => {}); return; }
    if (e.target.closest('[data-refresh]')) load();
  });

  load();
  return {};
}
