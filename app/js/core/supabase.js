/**
 * Minimal Supabase client.
 *
 * Hand-rolled rather than pulling the official SDK, which is ~30 KB gzipped for
 * realtime, storage and admin surfaces this app never touches. We need three
 * things — query rows, call a function, hold a session — and that is under 200
 * lines of fetch. On the connections these users have, 30 KB of unused
 * JavaScript is a real cost.
 *
 * Everything here speaks to PostgREST and GoTrue directly. Authorisation is
 * always the anon key plus, when signed in, the user's access token; the
 * database decides what that identity may do. No privileged key is ever here.
 */

import { CONFIG } from './config.js';

const BASE = CONFIG.supabase.url;
const ANON = CONFIG.supabase.anonKey;
const SESSION_KEY = 'foc.session.v1';

/* -------------------------------------------------------------- session -- */

function readSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeSession(session) {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* private mode — the session simply will not survive a reload */
  }
}

let session = readSession();
const listeners = new Set();

function setSession(next) {
  session = next;
  writeSession(next);
  for (const fn of listeners) fn(next);
}

export const currentSession = () => session;
export const currentUser = () => session?.user ?? null;

export function onAuthChange(fn) {
  listeners.add(fn);
  fn(session);
  return () => listeners.delete(fn);
}

/** Access tokens are short-lived; refresh before the request rather than after it fails. */
async function validToken() {
  if (!session) return null;

  const expiresAt = (session.expires_at ?? 0) * 1000;
  if (Date.now() < expiresAt - 60_000) return session.access_token;

  try {
    const res = await fetch(`${BASE}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: session.refresh_token }),
    });

    if (!res.ok) { setSession(null); return null; }

    const next = await res.json();
    setSession(next);
    return next.access_token;
  } catch {
    return session.access_token;     // offline: try the old one rather than fail
  }
}

/* Exported because Edge Functions are called with plain fetch rather than
   through `request()`, and they need the SAME refreshed token. `upload.js` used
   to read `currentSession().access_token` directly, which meant every function
   call — listing upload, spec extraction, partner video — started failing with
   "Invalid JWT" about an hour after sign-in, when the stored token expired and
   nothing refreshed it. */
export async function authHeaders() {
  const token = await validToken();
  return {
    apikey: ANON,
    Authorization: `Bearer ${token ?? ANON}`,
  };
}

/* ----------------------------------------------------------------- auth -- */

/**
 * Google sign-in. GoTrue redirects to Google, Google redirects back to
 * Supabase, Supabase returns here with tokens in the URL fragment.
 */
export function signInWithGoogle(redirectTo = location.origin + location.pathname) {
  // Whatever origin the app is actually being served from has to be on the
  // Supabase allow list. On a phone that is the machine's LAN address, never
  // 127.0.0.1 — which is the phone's own loopback and reaches nothing.
  const url = new URL(`${BASE}/auth/v1/authorize`);
  url.searchParams.set('provider', 'google');
  url.searchParams.set('redirect_to', redirectTo);
  location.assign(url.toString());
}

/**
 * Complete a sign-in when the page loads with tokens in the fragment, and strip
 * them from the URL so an access token is never left in history or shared in a
 * copied link.
 */
export function captureRedirect() {
  // Supabase reports failures in the query string and success in the fragment.
  // Surfacing the failure matters: the common one is a redirect URL that is not
  // on the allow list, which otherwise looks like "sign-in silently did nothing".
  const query = new URLSearchParams(location.search);
  if (query.get('error') || query.get('error_description')) {
    console.error(
      'sign-in failed:',
      query.get('error_description') || query.get('error'),
      '— add this exact origin to Supabase (Authentication > URL Configuration >',
      'Redirect URLs) and to the Google client JavaScript origins:',
      location.origin,
    );
    history.replaceState(null, '', location.pathname);
    return false;
  }

  if (!location.hash.includes('access_token')) return false;

  const params = new URLSearchParams(location.hash.slice(1));
  const access_token = params.get('access_token');
  if (!access_token) return false;

  setSession({
    access_token,
    refresh_token: params.get('refresh_token'),
    expires_at: Math.floor(Date.now() / 1000) + Number(params.get('expires_in') ?? 3600),
    user: null,                       // filled by fetchUser below
  });

  history.replaceState(null, '', location.pathname + location.search);
  return true;
}

export async function fetchUser() {
  const token = await validToken();
  if (!token) return null;

  const res = await fetch(`${BASE}/auth/v1/user`, {
    headers: { apikey: ANON, Authorization: `Bearer ${token}` },
  });

  if (!res.ok) { setSession(null); return null; }

  const user = await res.json();
  setSession({ ...session, user });
  return user;
}

export async function signOut() {
  const token = await validToken();
  if (token) {
    fetch(`${BASE}/auth/v1/logout`, {
      method: 'POST',
      headers: { apikey: ANON, Authorization: `Bearer ${token}` },
    }).catch(() => {});
  }
  setSession(null);
}

/* ------------------------------------------------------------- postgrest -- */

async function request(path, { method = 'GET', body, headers = {}, signal } = {}) {
  const res = await fetch(`${BASE}/rest/v1/${path}`, {
    method,
    signal,
    headers: {
      ...(await authHeaders()),
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const err = new Error(data?.message ?? `Supabase ${res.status}`);
    err.status = res.status;
    err.code = data?.code;
    err.hint = data?.hint;
    throw err;
  }

  return data;
}

/**
 * @param {string} table
 * @param {{select?: string, filters?: string[], order?: string, limit?: number, offset?: number}} q
 */
export function select(table, q = {}) {
  const parts = [`select=${q.select ?? '*'}`];

  for (const f of q.filters ?? []) parts.push(f);
  if (q.order) parts.push(`order=${q.order}`);
  if (q.limit != null) parts.push(`limit=${q.limit}`);
  if (q.offset != null) parts.push(`offset=${q.offset}`);

  return request(`${table}?${parts.join('&')}`, { signal: q.signal });
}

/**
 * @param {string} table
 * @param {object[]} rows
 * @param {{upsert?: boolean, select?: string}} [opts]
 *
 * `select` narrows what comes back. It matters more than it looks: the default
 * representation is `*`, and once a table has column-level grants — `profiles`
 * does, to keep `referred_by` off the public record — returning every column
 * fails on the columns the caller was never granted. Naming the columns you
 * actually want is the fix, and it is smaller over the wire besides.
 */
export function insert(table, rows, { upsert = false, select: cols } = {}) {
  const q = cols ? `?select=${cols}` : '';
  return request(`${table}${q}`, {
    method: 'POST',
    body: rows,
    headers: {
      Prefer: `return=representation${upsert ? ',resolution=merge-duplicates' : ''}`,
    },
  });
}

/**
 * @param {string} table
 * @param {string[]} filters PostgREST filter strings, e.g. ['id=eq.123']
 * @param {object} patch
 * @param {{select?: string}} [opts] columns to return; omit to return nothing
 *
 * DEFAULTS TO `return=minimal`, and that is the fix for a real bug.
 *
 * With `return=representation` PostgREST sends the updated row back as `*`.
 * On a table with COLUMN-LEVEL grants that fails on the columns the caller was
 * never granted — `profiles` is exactly such a table, narrowed in 0011 to keep
 * `referred_by` off the public record. So saving a seller's WhatsApp number
 * succeeded in the database and then failed on the way back, and the UI, quite
 * reasonably, reported it as a failure to save.
 *
 * `insert()` already carries this warning in its own doc comment; `update()`
 * simply never got the same treatment. Nothing in the app reads the returned
 * row, so returning nothing is both correct and cheaper.
 */
export function update(table, filters, patch, { select: cols } = {}) {
  const q = cols ? `&select=${cols}` : '';
  return request(`${table}?${filters.join('&')}${q}`, {
    method: 'PATCH',
    body: patch,
    headers: { Prefer: cols ? 'return=representation' : 'return=minimal' },
  });
}

export function remove(table, filters) {
  return request(`${table}?${filters.join('&')}`, { method: 'DELETE' });
}

/** Call a database function. Credits only ever move through these. */
export function rpc(fn, args = {}) {
  return request(`rpc/${fn}`, { method: 'POST', body: args });
}

/* --------------------------------------------------------------- storage -- */

/**
 * Upload one small file to a storage bucket.
 *
 * Only used for cover images, which are a few kilobytes each — the video
 * goes to Bunny over resumable TUS instead, because that is the upload that
 * actually fails on a bad connection.
 */
export async function uploadObject(bucket, path, blob, contentType) {
  const token = await validToken();
  if (!token) throw new Error('sign in first');

  const res = await fetch(`${BASE}/storage/v1/object/${bucket}/${path}`, {
    method: 'POST',
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      'Content-Type': contentType,
      'x-upsert': 'true',
    },
    body: blob,
  });

  if (!res.ok) throw new Error(`could not store ${path}: ${await res.text()}`);
  return publicObjectUrl(bucket, path);
}

export function publicObjectUrl(bucket, path) {
  return `${BASE}/storage/v1/object/public/${bucket}/${path}`;
}
