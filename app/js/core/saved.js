/**
 * Saved listings.
 *
 * TWO LAYERS, ON PURPOSE.
 *
 * The in-memory Set backed by localStorage is the one the UI reads, and it is
 * updated synchronously — a heart must fill on the tap, not after a round trip.
 * The `saved_listings` table is the durable copy, written behind that.
 *
 * This file used to be local ONLY, with a comment saying it would become a
 * table "once auth lands". Auth landed and this did not, so the profile's Saved
 * tab — which reads the table — was permanently empty no matter how many hearts
 * were tapped. That is the bug this fixes.
 *
 * SAVING WORKS SIGNED OUT. Requiring an account to save something would put a
 * sign-in wall in front of the cheapest, lowest-commitment action in the app.
 * Anonymous saves live on the device and are MERGED into the account on first
 * sign-in, so nothing a person saved before signing up is lost.
 *
 * The server is never the source of truth for what the UI draws, because it can
 * be slow or absent. It is the source of truth for what survives a new device.
 */

import { CONFIG } from './config.js';
import { currentUser, insert, remove, select, onAuthChange } from './supabase.js';

const KEY = 'foc.saved.v1';

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();          // private mode, quota, corrupt value — not fatal
  }
}

const ids = read();
const listeners = new Set();

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify([...ids]));
  } catch {
    /* saving is a convenience; never let storage failure break the feed */
  }
}

function emit(id, saved) {
  for (const fn of listeners) fn(id, saved);
}

const live = () => CONFIG.dataSource === 'supabase' && !!currentUser();

/* ------------------------------------------------------------ the writes -- */

/* Fire-and-forget. A failed sync must never undo the heart the user just
   tapped: the local state is already correct, and the next sign-in reconciles
   it. Silently reverting the UI because a request failed is worse than being
   briefly out of step with the server. */
function pushAdd(id) {
  if (!live()) return;
  insert('saved_listings', [{ user_id: currentUser().id, listing_id: id }], { upsert: true })
    .catch((err) => console.warn('save did not sync:', err.message));
}

function pushRemove(id) {
  if (!live()) return;
  remove('saved_listings', [
    `user_id=eq.${currentUser().id}`,
    `listing_id=eq.${id}`,
  ]).catch((err) => console.warn('unsave did not sync:', err.message));
}

/* ------------------------------------------------------------- the reads -- */

/**
 * Pull the account's saves down and push up anything saved on this device
 * while signed out.
 *
 * The merge is deliberately union, never replace. Someone who saved three
 * things on their phone before making an account keeps all three; someone
 * signing in on a second device gets what they saved on the first.
 */
export async function syncSaved() {
  if (!live()) return;

  try {
    const rows = await select('saved_listings', {
      select: 'listing_id',
      filters: [`user_id=eq.${currentUser().id}`],
      limit: 500,
    });

    const remote = new Set(rows.map((r) => String(r.listing_id)));

    // Anything local the server has not got yet.
    const toPush = [...ids].filter((id) => !remote.has(id));
    if (toPush.length) {
      await insert(
        'saved_listings',
        toPush.map((id) => ({ user_id: currentUser().id, listing_id: id })),
        { upsert: true },
      ).catch((err) => console.warn('save merge failed:', err.message));
    }

    // Anything remote this device did not know about.
    let changed = false;
    for (const id of remote) {
      if (!ids.has(id)) { ids.add(id); changed = true; emit(id, true); }
    }
    if (changed) persist();
  } catch (err) {
    console.warn('could not load saved listings:', err.message);
  }
}

// Sign in on a fresh device and the hearts fill in without a reload.
onAuthChange(() => { syncSaved(); });

/* ------------------------------------------------------------ public API -- */

export const isSaved = (id) => ids.has(String(id));

export function toggleSaved(id) {
  const key = String(id);
  const next = !ids.has(key);

  if (next) ids.add(key); else ids.delete(key);
  persist();
  emit(key, next);

  if (next) pushAdd(key); else pushRemove(key);

  return next;
}

/** Force a state rather than flipping — used by the lightbox's save button. */
export function setSaved(id, saved) {
  const key = String(id);
  if (ids.has(key) === saved) return saved;
  return toggleSaved(key);
}

export const savedIds = () => [...ids];
export const savedCount = () => ids.size;

export function onSavedChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
