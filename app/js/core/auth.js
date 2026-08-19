/**
 * Identity.
 *
 * Sits on top of the raw Supabase client and answers the three questions the
 * rest of the app actually asks: who is this, may they sell, and what is their
 * credit balance.
 *
 * The student check here is for the INTERFACE only — showing or hiding the sell
 * button. The real lock is the `is_student()` policy in the database, which
 * reads the email from the JWT. Anything decided in this file can be bypassed
 * with devtools; nothing decided in a policy can.
 */

import { CONFIG } from './config.js';
import {
  currentUser, onAuthChange, signInWithGoogle, signOut,
  captureRedirect, fetchUser, insert, select, rpc,
} from './supabase.js';

const STUDENT_DOMAIN = CONFIG.campus.studentDomain;

let profile = null;
let wallet = null;
const listeners = new Set();

function emit() {
  const state = { user: currentUser(), profile, wallet, isStudent: isStudent() };
  for (const fn of listeners) fn(state);
}

export function onAccountChange(fn) {
  listeners.add(fn);
  fn({ user: currentUser(), profile, wallet, isStudent: isStudent() });
  return () => listeners.delete(fn);
}

/* ------------------------------------------------------------- identity -- */

export function isStudent() {
  const email = currentUser()?.email ?? '';
  return email.toLowerCase().endsWith(STUDENT_DOMAIN);
}

export const account = () => ({ user: currentUser(), profile, wallet });
export const creditBalance = () => (wallet ? wallet.granted + wallet.purchased : 0);

/* --------------------------------------------------------------- flows -- */

export { signInWithGoogle };

export async function leave() {
  await signOut();
  profile = null;
  wallet = null;
  emit();
}

/**
 * Make sure a profile row exists for this user.
 *
 * Done from the client because the insert policy already allows exactly this
 * (`id = auth.uid()`) and it avoids another migration. A database trigger on
 * `auth.users` would be sturdier — worth moving to later, since a client that
 * dies between sign-in and this call leaves a session with no profile.
 */
async function ensureProfile(user) {
  const existing = await select('profiles', {
    select: 'id,display_name,role,verified,whatsapp',
    filters: [`id=eq.${user.id}`],
    limit: 1,
  });

  if (existing.length) return existing[0];

  const name = user.user_metadata?.full_name
    ?? user.user_metadata?.name
    ?? (user.email ?? 'Student').split('@')[0];

  const [row] = await insert('profiles', [{ id: user.id, display_name: name }], { upsert: true });
  return row;
}

/**
 * Top up the daily credit grant.
 *
 * Called on every start rather than from a scheduled job: the function is
 * idempotent per day, so a second call does nothing, and a cron that fails to
 * fire would otherwise leave sellers with no allowance.
 */
async function refreshCredits() {
  try {
    // No arguments: the grant size is read from the database, never sent by
    // the client. It used to be a parameter, which meant anyone could ask for
    // any number of credits.
    const rows = await rpc('refresh_daily_credits', {});
    return Array.isArray(rows) ? rows[0] : rows;
  } catch (err) {
    // A missing function means migration 0002 has not been applied yet. The
    // marketplace still browses fine without a wallet, so this is not fatal.
    if (err.status === 404 || err.code === 'PGRST202') return null;
    throw err;
  }
}

/**
 * Run once at startup. Completes a redirect if we came back from Google, loads
 * the user, and makes sure the profile and wallet exist.
 */
export async function initAuth() {
  captureRedirect();

  const user = await fetchUser();
  if (!user) { emit(); return null; }

  try {
    profile = await ensureProfile(user);
    wallet = await refreshCredits();
  } catch (err) {
    console.error('account setup failed:', err);
  }

  emit();
  return user;
}

// Keep derived state in step if the session is dropped elsewhere.
onAuthChange((session) => {
  if (!session) { profile = null; wallet = null; emit(); }
});
