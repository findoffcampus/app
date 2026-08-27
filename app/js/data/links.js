/**
 * Outbound links the app shows, read from the `app_links` table.
 *
 * These are the things that change without the code changing — a new
 * walkthrough video, a WhatsApp community, an Instagram page. Writing them into
 * the JavaScript means a deploy every time one moves, for content that is not
 * code, decided by someone who is usually holding a phone.
 *
 * Cached for the session: the table has a handful of rows and they do not move
 * mid-visit, so re-fetching per screen would be a request for an answer that
 * cannot have changed.
 *
 * A missing or unreachable link resolves to null and the caller HIDES the
 * control. A button that goes nowhere is worse than no button — it looks like
 * the app is broken rather than like the feature is not ready.
 */

import { CONFIG } from '../core/config.js';
import { select } from '../core/supabase.js';

let cache = null;
let inflight = null;

function load() {
  if (cache) return Promise.resolve(cache);
  if (inflight) return inflight;

  if (CONFIG.dataSource !== 'supabase') {
    cache = {};
    return Promise.resolve(cache);
  }

  inflight = select('app_links', {
    select: 'key,url,label',
    filters: ['active=is.true'],
    limit: 50,
  })
    .then((rows) => {
      cache = Object.fromEntries((rows ?? []).map((r) => [r.key, r]));
      inflight = null;
      return cache;
    })
    .catch((err) => {
      console.warn('app_links unavailable:', err.message);
      cache = {};
      inflight = null;
      return cache;
    });

  return inflight;
}

/**
 * @param {string} key
 * @returns {Promise<{url: string, label: string}|null>}
 */
export async function appLink(key) {
  const all = await load();
  const row = all[key];
  return row?.url ? { url: row.url, label: row.label || 'Open' } : null;
}
