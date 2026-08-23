/**
 * Platform settings.
 *
 * Everything here is a row in `platform_config`, read by the database when it
 * ranks the feed. It is server-side precisely so it can be changed from a phone
 * at ten at night without a deploy — which is when a feed problem is actually
 * noticed.
 *
 * AUTO-APPROVE IS ON AT LAUNCH AND THAT IS DELIBERATE. There is no dedicated
 * moderator, and a new seller who publishes and cannot see their own listing
 * concludes the app is broken and does not come back. The queue still records
 * everything, so review happens after the fact rather than not at all. Turn it
 * off the day there is somebody to watch the queue.
 *
 * Each field says what it does in the same words the code means, because a
 * number here with no explanation gets changed by guesswork.
 */

import { select, update } from '../../app/js/core/supabase.js';
import { act } from './admin.js';

const FIELDS = [
  {
    key: 'auto_approve_listings',
    type: 'toggle',
    label: 'Publish listings without review',
    help: 'On: a seller\'s listing goes live immediately. Off: it waits in '
        + 'Listings → Awaiting review. Keep this on until somebody is actually '
        + 'watching the queue.',
  },
  {
    key: 'exploration_floor',
    type: 'number', min: 0, max: 500,
    label: 'Exploration floor (impressions)',
    help: 'Every new listing is shown this many times before ranking is allowed '
        + 'to bury it. This is what stops a handful of sellers taking all the '
        + 'views and the rest giving up. Raising it favours new sellers; '
        + 'lowering it favours proven listings.',
  },
  {
    key: 'seller_diversity_cap',
    type: 'number', min: 1, max: 10,
    label: 'Cards per seller before they are pushed back',
    help: 'A seller\'s listings beyond this many are moved behind everyone '
        + 'else\'s rather than removed. Stops one prolific shop filling the feed.',
  },
  {
    key: 'bump_multiplier',
    type: 'number', min: 1, max: 10, step: 0.1,
    label: 'Bump multiplier',
    help: 'How much a paid bump multiplies a listing\'s ranking score. A bump is '
        + 'a thumb on the scale, not a pin to the top — it still has to clear '
        + 'the exploration floor and the per-seller cap.',
  },
  {
    key: 'partner_slot_first',
    type: 'number', min: 2, max: 50,
    label: 'First partner card at position',
    help: 'How far into the feed the billboard first appears.',
  },
  {
    key: 'partner_slot_every',
    type: 'number', min: 4, max: 60,
    label: 'Then every N cards',
    help: 'Spacing between billboard slots. Partners rotate through them in '
        + 'least-shown-first order, so everyone gets an equal share.',
  },
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

export function mountSettings(host) {
  host.innerHTML = '<p class="ad-empty">Loading…</p>';

  async function load() {
    let cfg;
    try {
      cfg = (await select('platform_config', { select: '*', limit: 1 }))[0];
    } catch (err) {
      host.innerHTML = `<p class="ad-empty">Could not load settings — ${esc(err.message)}</p>`;
      return;
    }
    if (!cfg) {
      host.innerHTML = '<p class="ad-empty">No config row. Run migration 0013.</p>';
      return;
    }

    host.innerHTML = `
      <form class="ad-form ad-form-wide">
        ${FIELDS.map((f) => `
          <div class="ad-setting">
            <label class="ad-label">
              ${esc(f.label)}
              ${f.type === 'toggle'
                ? `<input type="checkbox" data-key="${f.key}" ${cfg[f.key] ? 'checked' : ''}>`
                : `<input class="ad-input ad-input-num" type="number" data-key="${f.key}"
                       min="${f.min}" max="${f.max}" step="${f.step ?? 1}"
                       value="${esc(cfg[f.key])}">`}
            </label>
            <p class="ad-note">${esc(f.help)}</p>
          </div>`).join('')}
      </form>
    `;
  }

  // Saved on change rather than behind a Save button. There is one row and one
  // person editing it; a Save button here mostly produces changes that were
  // typed and never applied.
  host.addEventListener('change', async (e) => {
    const input = e.target.closest('[data-key]');
    if (!input) return;

    const key = input.dataset.key;
    const value = input.type === 'checkbox' ? input.checked : Number(input.value);

    await act(`Saved ${key}`, () => update('platform_config', ['id=eq.true'], {
      [key]: value,
      updated_at: new Date().toISOString(),
    })).catch(() => load());
  });

  load();
  return {};
}
