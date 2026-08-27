/**
 * Saving a seller's WhatsApp number — once, for every screen that does it.
 *
 * WHY IT READS BACK
 *
 * A PATCH that returns 2xx is not proof the value is stored. `0021` revoked
 * anonymous SELECT on `profiles.whatsapp`, which is right for privacy but means
 * nobody — not the seller, not the operator, not a support conversation — can
 * see what is actually in the column. "Saved" was therefore a claim the app
 * made about itself with nothing behind it, and when the number turned out to
 * be missing there was no way to tell whether the write or the read was wrong.
 *
 * So the write is followed by a read of the caller's own row, and the number
 * shown back is the one the SERVER returned. If they disagree, the save
 * failed and it says so. A signed-in user can read their own row because the
 * `authenticated` grant still includes the column; only `anon` lost it.
 *
 * Both the profile page and the studio call this, so they cannot drift into
 * two different ideas of what "saved" means.
 */

import { select, update, currentUser } from './supabase.js';
import { toInternational, forDisplay } from './phone.js';

/**
 * @param {string} raw whatever the seller typed
 * @returns {Promise<{stored: string, display: string}>}
 * @throws {Error} with a message fit to show the user
 */
export async function saveWhatsapp(raw) {
  const user = currentUser();
  if (!user) throw new Error('Sign in first.');

  const intl = toInternational(raw);
  if (!intl) {
    throw new Error('That does not look like a Nigerian mobile number.');
  }

  await update('profiles', [`id=eq.${user.id}`], { whatsapp: intl });

  // The verification step. Without it "Saved" means "the request did not
  // throw", which is not the same thing.
  const rows = await select('profiles', {
    select: 'whatsapp',
    filters: [`id=eq.${user.id}`],
    limit: 1,
  });

  const stored = rows?.[0]?.whatsapp ?? null;

  if (!stored) {
    throw new Error('The number did not save. Check your connection and try again.');
  }
  if (stored !== intl) {
    throw new Error(`The server stored ${forDisplay(stored)} instead. Try again.`);
  }

  return { stored, display: forDisplay(stored) };
}

/** What the server currently holds for this user, or null. */
export async function currentWhatsapp() {
  const user = currentUser();
  if (!user) return null;

  try {
    const rows = await select('profiles', {
      select: 'whatsapp',
      filters: [`id=eq.${user.id}`],
      limit: 1,
    });
    return rows?.[0]?.whatsapp ?? null;
  } catch {
    return null;
  }
}
