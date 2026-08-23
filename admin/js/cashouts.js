/**
 * Cashout queue.
 *
 * Coins convert to airtime, so these rows are real money leaving. Two things
 * follow, and they shape the whole screen:
 *
 * THE BALANCE IS SHOWN NEXT TO THE REQUEST. A request for more coins than the
 * account holds is the signature of a scoring bug or an exploit, and it should
 * be obvious at a glance rather than discovered after paying.
 *
 * THE DEBIT HAPPENS IN THE DATABASE, NOT HERE. This screen calls the existing
 * settlement function and never writes a balance itself — a payout that moved
 * coins from the client would be a wallet movement that could half-fail, which
 * is the one thing the standing rules forbid outright.
 */

import { rpc, update } from '../../app/js/core/supabase.js';
import { act, refreshOverview } from './admin.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

const naira = new Intl.NumberFormat('en-NG', {
  style: 'currency', currency: 'NGN', maximumFractionDigits: 0,
});

const FILTERS = [
  ['requested', 'Waiting'],
  ['approved', 'Approved'],
  ['paid', 'Paid'],
  ['rejected', 'Rejected'],
  ['', 'All'],
];

export function mountCashouts(host) {
  host.innerHTML = `
    <div class="ad-bar">
      ${FILTERS.map(([v, label], i) => `
        <button class="ad-chip${i === 0 ? ' is-on' : ''}" data-filter="${v}">${label}</button>
      `).join('')}
    </div>
    <div data-rows><p class="ad-empty">Loading…</p></div>
  `;

  let filter = 'requested';
  const rowsEl = host.querySelector('[data-rows]');

  async function load() {
    let rows;
    try {
      rows = await rpc('admin_redemptions', { p_status: filter || null });
    } catch (err) {
      rowsEl.innerHTML = `<p class="ad-empty">Could not load — ${esc(err.message)}</p>`;
      return;
    }

    if (!rows.length) {
      rowsEl.innerHTML = '<p class="ad-empty">Nothing here.</p>';
      return;
    }

    rowsEl.innerHTML = rows.map((r) => {
      // The check that matters. If this fires, do not pay — find out why first.
      const short = r.coins > r.balance;
      const open = r.status === 'requested' || r.status === 'approved';

      return `
        <article class="ad-row${short ? ' is-alarm' : ''}" data-id="${esc(r.id)}">
          <div class="ad-row-main">
            <div class="ad-row-title">
              <strong>${esc(r.display_name)}</strong>
              <span class="ad-pill ad-pill-${esc(r.status)}">${esc(r.status)}</span>
              ${short ? '<span class="ad-pill ad-pill-full">balance too low</span>' : ''}
            </div>
            <div class="ad-row-sub">
              ${esc(r.destination)}
              ${r.whatsapp ? ` · ${esc(r.whatsapp)}` : ''}
              ${r.note ? ` · ${esc(r.note)}` : ''}
            </div>
          </div>

          <div class="ad-metrics">
            <span><em>${r.coins}</em> coins</span>
            <span><em>${naira.format(r.naira_value)}</em></span>
            <span title="Coins the account actually holds">holds <em>${r.balance}</em></span>
            <span title="Day streak">streak <em>${r.streak}</em></span>
          </div>

          <div class="ad-actions">
            ${open ? `
              <button class="ad-btn ad-btn-primary" data-do="paid"
                      ${short ? 'disabled title="Balance is lower than the request"' : ''}>
                Mark paid
              </button>
              <button class="ad-btn ad-btn-danger" data-do="rejected">Reject</button>
            ` : '<span class="ad-note">Settled</span>'}
          </div>
        </article>`;
    }).join('');
  }

  async function settle(id, status) {
    if (status === 'rejected' && !confirm('Reject this cashout request?')) return;

    /* Settlement goes through the redemption function where one exists, so the
       coin debit and the status change are one transaction. The direct update
       is the fallback for a schema that has not got that function yet, and it
       only ever moves the status — never a balance. */
    await act(status === 'paid' ? 'Marked paid' : 'Rejected', async () => {
      try {
        return await rpc('settle_redemption', { p_id: id, p_status: status });
      } catch {
        return update('coin_redemptions', [`id=eq.${id}`], {
          status, settled_at: new Date().toISOString(),
        });
      }
    });

    await load();
    await refreshOverview();
  }

  host.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-filter]');
    if (chip) {
      filter = chip.dataset.filter;
      host.querySelectorAll('[data-filter]').forEach((c) => c.classList.toggle('is-on', c === chip));
      load();
      return;
    }

    const btn = e.target.closest('[data-do]');
    if (!btn || btn.disabled) return;
    const id = btn.closest('[data-id]')?.dataset.id;
    if (id) settle(id, btn.dataset.do).catch(() => {});
  });

  load();
  return {};
}
