/**
 * The partner billboard — one recurring slot in the feed.
 *
 * WHY ONE SLOT AND NOT A CARD EACH
 *
 * With five tutorial centres each holding their own permanent card, they would
 * occupy most of the first screen and the feed would stop being a marketplace.
 * Giving one of them a card and not the others turns a favour into a grievance.
 * So there is a single slot and everybody rotates through it: same position,
 * same size, same share of impressions. The deal is then easy to describe
 * honestly — "you are in the rotation" — and easy to audit, because the admin
 * panel shows each partner's share.
 *
 * ONE PARTNER AT A TIME, WITH THEIR OWN NAME AND BUTTON
 *
 * The slot is never a montage of everybody. Each appearance is one partner's
 * video carrying that partner's name and that partner's call to action, so a
 * student always knows exactly who they are looking at and who they would be
 * contacting. Dropping the button to avoid the ambiguity would have solved it
 * by making the slot worthless to the people who gave us their students.
 *
 * IT SAYS "PARTNER" ON IT
 *
 * An ad dressed as a student listing poisons the one thing this marketplace
 * has, which is that everything in it is real. The label costs a partner
 * nothing and is what keeps the other ninety-nine cards believable.
 */

import { rpc, select } from '../core/supabase.js';
import { CONFIG } from '../core/config.js';
import { resolveMedia } from '../core/media.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/** Where the slots fall. Overridden by platform_config once it loads. */
let layout = { first: 7, every: 12 };
let queue = [];
let drained = false;

/** True at feed position `i` (0-based) if a billboard belongs there. */
export function isSlot(i) {
  const { first, every } = layout;
  return i + 1 >= first && (i + 1 - first) % every === 0;
}

/**
 * Fill the rotation. Asks for more than one so a long scroll does not need a
 * request per slot, and so the same partner does not appear twice in a screen.
 */
export async function loadPartners(count = 6) {
  if (CONFIG.dataSource !== 'supabase') return;

  // platform_config is world-readable, so the slot spacing can be tuned from
  // the admin panel and picked up on the next feed load without a deploy.
  try {
    const [cfg] = await select('platform_config', {
      select: 'partner_slot_first,partner_slot_every',
      limit: 1,
    });
    if (cfg) layout = { first: cfg.partner_slot_first, every: cfg.partner_slot_every };
  } catch { /* the defaults above are fine */ }

  try {
    queue = (await rpc('next_partners', { p_count: count })) ?? [];
    drained = queue.length === 0;
  } catch (err) {
    console.warn('partners unavailable:', err);
    queue = [];
    drained = true;
  }
}

/**
 * The next partner to show, or null.
 *
 * Returning null is a normal outcome, not an error: with no partners signed up
 * the feed simply shows an ordinary listing in that position. A billboard slot
 * that renders an empty box because nobody bought it is worse than no slot.
 */
export function takePartner() {
  if (drained || !queue.length) return null;
  return queue.shift() ?? null;
}

export function partnerCard(p) {
  let poster = null;
  try {
    poster = resolveMedia(
      { provider: p.media_provider, id: p.media_id },
      { posterWidth: 720 },
    ).poster;
  } catch { /* no thumbnail; the card still works */ }

  return `
    <article class="gtile ptile s-tall" data-partner="${esc(p.id)}">
      ${poster ? `<img class="gtile-poster" src="${esc(poster)}" alt="" loading="lazy">` : ''}
      <video class="gtile-video" muted playsinline preload="none"
             data-partner-video="${esc(p.media_id)}"></video>

      <span class="ptile-badge">Partner</span>

      <div class="gtile-body ptile-body">
        <span class="gtile-title">${esc(p.name)}</span>
        ${p.tagline ? `<span class="ptile-tag">${esc(p.tagline)}</span>` : ''}
        ${p.link_url ? `
          <a class="ptile-cta" href="${esc(p.link_url)}" target="_blank" rel="noopener"
             data-partner-cta="${esc(p.id)}">${esc(p.link_label || 'Learn more')}</a>` : ''}
      </div>
    </article>`;
}

/* --------------------------------------------------------- counting -- */

/* Batched, exactly like listing views: a scroll past three billboards is one
   request rather than three. The count is the basis of what we tell a partner
   they got, so it is server-side and never a number the browser keeps. */
const seen = new Set();
let flushTimer = null;

export function countImpression(partnerId) {
  if (!partnerId || seen.has(partnerId)) return;
  seen.add(partnerId);

  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    const ids = [...seen];
    seen.clear();
    if (!ids.length || CONFIG.dataSource !== 'supabase') return;
    rpc('bump_partner_impressions', { p_ids: ids }).catch(() => {});
  }, 1200);
}

export function countClick(partnerId) {
  if (!partnerId || CONFIG.dataSource !== 'supabase') return;
  rpc('bump_partner_click', { p_id: partnerId }).catch(() => {});
}
