/**
 * Saved listings — the "loves" list.
 *
 * Local for now. Once auth lands this becomes a table with RLS and the same
 * interface, so nothing above it changes. Kept deliberately small: a Set of
 * ids, written through to localStorage, with a change event so any surface
 * showing saved state stays in sync without polling.
 */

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

export const isSaved = (id) => ids.has(String(id));

export function toggleSaved(id) {
  const key = String(id);
  const next = !ids.has(key);

  if (next) ids.add(key); else ids.delete(key);
  persist();
  emit(key, next);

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
