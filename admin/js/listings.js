/**
 * Listings moderation.
 *
 * The table is built around the decision an admin is actually making, which is
 * almost never "delete this". It is "why is this seller getting nothing" or
 * "why is this one everywhere", and both are answered by views, leads and the
 * ratio between them — so those are columns, not something behind a click.
 *
 * PAUSE IS THE DEFAULT ACTION AND DELETE IS DELIBERATELY AWKWARD. Pausing keeps
 * the video, keeps the seller's work, and is one tap to undo. Deleting the video
 * from Bunny cannot be undone and the seller has to re-record, so it asks first
 * and says exactly what it is about to do.
 */

import { rpc } from '../../app/js/core/supabase.js';
import { act, refreshOverview, toast } from './admin.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const naira = new Intl.NumberFormat('en-NG', {
  style: 'currency', currency: 'NGN', maximumFractionDigits: 0,
});

/** "in 3 days" / "2 days ago" — an admin scans these, they should not do sums. */
function when(iso) {
  if (!iso) return '—';
  const ms = new Date(iso) - Date.now();
  const days = Math.round(Math.abs(ms) / 86_400_000);
  const hours = Math.round(Math.abs(ms) / 3_600_000);
  const unit = days >= 1 ? `${days}d` : `${hours}h`;
  return ms >= 0 ? `in ${unit}` : `${unit} ago`;
}

const STATUSES = ['', 'available', 'pending', 'sold', 'removed'];

export function mountListings(host) {
  host.innerHTML = `
    <div class="ad-bar">
      <select class="ad-input" data-status>
        ${STATUSES.map((s) => `<option value="${s}">${s ? esc(s) : 'All statuses'}</option>`).join('')}
      </select>
      <input class="ad-input" data-search placeholder="Search title or seller…" autocomplete="off">
      <button class="ad-btn" data-refresh>Refresh</button>
    </div>
    <div data-rows><p class="ad-empty">Loading…</p></div>
  `;

  const rowsEl = host.querySelector('[data-rows]');
  let rows = [];
  let timer = null;

  async function load() {
    const status = host.querySelector('[data-status]').value || null;
    const search = host.querySelector('[data-search]').value || null;

    try {
      rows = await rpc('admin_listings', {
        p_status: status, p_search: search, p_limit: 100, p_offset: 0,
      });
    } catch (err) {
      rowsEl.innerHTML = `<p class="ad-empty">Could not load listings — ${esc(err.message)}</p>`;
      return;
    }

    if (!rows.length) {
      rowsEl.innerHTML = '<p class="ad-empty">Nothing matches.</p>';
      return;
    }

    rowsEl.innerHTML = rows.map(card).join('');
  }

  function card(l) {
    const live = l.status === 'available' && new Date(l.feed_until) > new Date();
    const bumped = l.bumped_until && new Date(l.bumped_until) > new Date();
    const atCeiling = l.lead_count >= l.max_leads;

    // Leads per hundred views. The single most useful number on this screen:
    // it separates "nobody saw it" from "everybody saw it and nobody wanted it",
    // which call for opposite responses.
    const rate = l.view_count > 0
      ? `${((l.lead_count / l.view_count) * 100).toFixed(1)}%`
      : '—';

    return `
      <article class="ad-row${live ? '' : ' is-off'}" data-id="${esc(l.id)}">
        <div class="ad-row-main">
          <div class="ad-row-title">
            <strong>${esc(l.title)}</strong>
            <span class="ad-pill ad-pill-${esc(l.status)}">${esc(l.status)}</span>
            ${bumped ? '<span class="ad-pill ad-pill-bump">bumped</span>' : ''}
            ${atCeiling ? '<span class="ad-pill ad-pill-full">lead ceiling</span>' : ''}
            ${l.purged_at ? '<span class="ad-pill ad-pill-gone">video deleted</span>' : ''}
          </div>
          <div class="ad-row-sub">
            ${esc(l.seller_name)}${l.seller_verified ? ' ✓' : ''}
            · ${esc(l.category)}
            · ${naira.format(l.price)}
            · ${esc(l.card_size)}
            ${l.relist_count > 0 ? ` · relisted ${l.relist_count}×` : ''}
          </div>
        </div>

        <div class="ad-metrics">
          <span title="Views"><em>${l.view_count}</em> views</span>
          <span title="Leads against this listing's ceiling"><em>${l.lead_count}/${l.max_leads}</em> leads</span>
          <span title="Leads per view"><em>${rate}</em> rate</span>
          <span title="Leaves the feed">${when(l.feed_until)}</span>
        </div>

        <div class="ad-actions">
          ${l.status === 'available'
            ? '<button class="ad-btn" data-do="pause">Pause</button>'
            : '<button class="ad-btn" data-do="restore">Restore</button>'}
          <button class="ad-btn" data-do="bump">Bump 24h</button>
          <button class="ad-btn" data-do="leads">Leads…</button>
          <button class="ad-btn ad-btn-danger" data-do="purge"
                  ${l.purged_at ? 'disabled' : ''}>Delete video</button>
        </div>
      </article>`;
  }

  /* ------------------------------------------------------------ actions -- */

  async function onAction(id, what, btn) {
    const row = rows.find((r) => r.id === id);
    if (!row) return;

    if (what === 'pause') {
      await act('Paused', () => rpc('admin_set_status', { p_id: id, p_status: 'removed' }));
    } else if (what === 'restore') {
      await act('Restored', () => rpc('admin_set_status', { p_id: id, p_status: 'available' }));
    } else if (what === 'bump') {
      await act('Bumped for 24h', () => rpc('admin_bump', { p_id: id, p_hours: 24 }));
    } else if (what === 'leads') {
      const next = prompt(
        `Lead ceiling for “${row.title}”.\n\n`
        + `It has taken ${row.lead_count} so far and stops appearing in the feed at `
        + `${row.max_leads}.`,
        String(row.max_leads),
      );
      if (next === null) return;
      const n = Number(next);
      if (!Number.isFinite(n) || n < 1) { toast('That is not a number', true); return; }
      await act('Ceiling updated', () => rpc('admin_set_max_leads', { p_id: id, p_max: n }));
    } else if (what === 'purge') {
      // Spelled out, because this is the one action on the screen that destroys
      // something the seller cannot get back.
      const ok = confirm(
        `Delete the VIDEO for “${row.title}” from Bunny?\n\n`
        + 'This cannot be undone. The listing stays as a record but the seller '
        + 'would have to record and upload again to relist it.\n\n'
        + 'To take it out of the feed without destroying anything, use Pause instead.',
      );
      if (!ok) return;
      await act('Queued for deletion', () => rpc('admin_purge_media', { p_id: id, p_reason: 'manual' }));
    }

    if (btn) btn.blur();
    await load();
    await refreshOverview();
  }

  host.addEventListener('click', (e) => {
    if (e.target.closest('[data-refresh]')) { load(); return; }
    const btn = e.target.closest('[data-do]');
    if (!btn) return;
    const id = btn.closest('[data-id]')?.dataset.id;
    if (id) onAction(id, btn.dataset.do, btn).catch(() => {});
  });

  host.addEventListener('change', (e) => {
    if (e.target.closest('[data-status]')) load();
  });

  host.addEventListener('input', (e) => {
    if (!e.target.closest('[data-search]')) return;
    clearTimeout(timer);
    timer = setTimeout(load, 250);
  });

  load();

  return { dispose() { clearTimeout(timer); } };
}
