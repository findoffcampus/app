/**
 * "Buyers tried to reach you."
 *
 * A seller with listings and no WhatsApp number is in the worst position the
 * app can put anyone in: paying credits for a listing, collecting views,
 * receiving enquiries, and losing every one of them silently. Nothing in the
 * interface tells them, because from their side it looks exactly like a listing
 * nobody wanted.
 *
 * So this says how many people actually tapped Message. "Add your number" is a
 * chore; "nine people tried to reach you this week" is the same request with
 * the evidence attached.
 *
 * RULES IT FOLLOWS
 *
 * - Only for someone who HAS listings. A buyer is never asked for a number.
 * - Never shown twice in a day once dismissed. It is a reminder, not a wall —
 *   and a banner that cannot be dismissed teaches people to ignore banners.
 * - Dismissal is per device in localStorage. It is a nudge; it does not deserve
 *   a database write or a round trip.
 * - It goes away by itself the moment a number is saved, because the whole
 *   thing is driven by `has_contact` from the server.
 */

import { rpc } from '../core/supabase.js';
import { onAccountChange } from '../core/auth.js';

const KEY = 'foc.nudge.contact.v1';
const DAY = 86_400_000;

function dismissedRecently() {
  try {
    const at = Number(localStorage.getItem(KEY) ?? 0);
    return Date.now() - at < DAY;
  } catch {
    return false;
  }
}

function remember() {
  try { localStorage.setItem(KEY, String(Date.now())); } catch { /* private mode */ }
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/**
 * @param {HTMLElement} host where the banner is inserted (top of the feed)
 * @param {{onFix: () => void}} opts what the button does — opens the profile
 */
export function mountSellerNudge(host, { onFix } = {}) {
  let el = null;

  function remove() {
    el?.remove();
    el = null;
  }

  function show(status) {
    if (el) return;

    const tried = status.recent_missed || status.missed_leads || 0;

    /* The headline is the number when there is one, because that is the part
       that is news. With no enquiries yet it is still worth asking, but framed
       as preparation rather than loss. */
    const headline = tried > 0
      ? `${tried} ${tried === 1 ? 'buyer has' : 'buyers have'} tried to reach you`
      : 'Buyers cannot reach you';

    const body = tried > 0
      ? 'They tapped Message on your listing and there was no number to open. '
        + 'Add yours and the next one gets through.'
      : 'Your listings have no WhatsApp number on them, so the Message button '
        + 'goes nowhere. It takes a second to fix.';

    el = document.createElement('div');
    el.className = 'nudge';
    el.setAttribute('role', 'status');
    el.innerHTML = `
      <div class="nudge-body">
        <strong>${esc(headline)}</strong>
        <p>${esc(body)}</p>
      </div>
      <div class="nudge-actions">
        <button class="nudge-go" data-fix>Add my number</button>
        <button class="nudge-x" data-dismiss aria-label="Dismiss">✕</button>
      </div>`;

    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-dismiss]')) { remember(); remove(); return; }
      if (e.target.closest('[data-fix]')) { remember(); remove(); onFix?.(); }
    });

    host.prepend(el);
  }

  async function check() {
    remove();
    if (dismissedRecently()) return;

    try {
      const [status] = (await rpc('my_seller_status')) ?? [];
      if (!status) return;

      // Not a seller, or already reachable — nothing to say.
      if (status.has_contact || !status.total_listings) return;

      show(status);
    } catch (err) {
      // A nudge is not worth an error. If the function is not deployed yet,
      // the app simply carries on without it.
      console.warn('seller status unavailable:', err.message);
    }
  }

  // Re-checked whenever the account changes, which also covers the first load.
  const off = onAccountChange((s) => {
    if (s.user) check(); else remove();
  });

  return { check, dispose() { off(); remove(); } };
}
