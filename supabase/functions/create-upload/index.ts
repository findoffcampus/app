/**
 * create-upload — hands the browser a signed, single-use upload target.
 *
 * The Bunny API key lives here and NEVER leaves. An earlier draft of this file
 * returned it to the client inside `uploadHeaders`, which would have been worse
 * than the unsigned Cloudinary preset the rebuild exists to fix — that preset
 * only allowed uploads, whereas the Stream key also deletes.
 *
 * Instead the browser gets a TUS signature: a SHA-256 of
 * (libraryId + apiKey + expiry + videoId). It is valid for one video, expires
 * in an hour, and cannot be replayed against anything else. TUS also gives
 * resumable uploads, which matters more here than anywhere — a listing that
 * dies at 90% on mobile data is a seller who never comes back.
 *
 * Deploy:
 *   supabase functions deploy create-upload
 *   supabase secrets set BUNNY_STREAM_API_KEY=xxx BUNNY_LIBRARY_ID=731802
 */

const BUNNY_API = 'https://video.bunnycdn.com';
const TUS_ENDPOINT = 'https://video.bunnycdn.com/tusupload';
const SIGNATURE_TTL_SECONDS = 3600;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const apiKey = Deno.env.get('BUNNY_STREAM_API_KEY');
  const libraryId = Deno.env.get('BUNNY_LIBRARY_ID');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');

  if (!apiKey || !libraryId) return json({ error: 'server not configured' }, 500);

  /* --- the caller must be a signed-in student ----------------------------
     Checked here as well as in the database, because this endpoint spends a
     real resource. RLS cannot help: no row is being written yet, so without
     this anyone holding the public anon key could create unlimited videos in
     the library and run up the bill. */

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token || token === anonKey) return json({ error: 'sign in first' }, 401);

  const who = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey!, Authorization: `Bearer ${token}` },
  });
  if (!who.ok) return json({ error: 'invalid session' }, 401);

  const user = await who.json();
  const email = String(user.email ?? '').toLowerCase();
  const isStudent = email.endsWith('@student.oauife.edu.ng');

  /* Admins upload partner videos, and an admin is not a student — the operator
     account is an ordinary Gmail. The student rule exists to stop strangers
     burning Bunny quota, not to stop the person who owns the library.
     The role is read from `profiles` with the CALLER'S OWN token, so this
     cannot be spoofed by a header: an ordinary user's token simply reads back
     their own row and their own role. */
  let isAdmin = false;
  if (!isStudent) {
    const prof = await fetch(
      `${supabaseUrl}/rest/v1/profiles?id=eq.${user.id}&select=role&limit=1`,
      { headers: { apikey: anonKey!, Authorization: `Bearer ${token}` } },
    );
    if (prof.ok) {
      const rows = await prof.json().catch(() => []);
      isAdmin = rows?.[0]?.role === 'admin';
    }
  }

  if (!isStudent && !isAdmin) {
    return json({ error: 'listing needs a student address' }, 403);
  }

  /* --- create the video object, server side ----------------------------- */

  let title = 'listing';
  try {
    const body = await req.json();
    if (typeof body?.title === 'string' && body.title.trim()) {
      title = body.title.trim().slice(0, 90);
    }
  } catch { /* title is cosmetic */ }

  const created = await fetch(`${BUNNY_API}/library/${libraryId}/videos`, {
    method: 'POST',
    headers: { AccessKey: apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });

  if (!created.ok) {
    return json({ error: 'could not create video', detail: await created.text() }, 502);
  }

  const { guid } = await created.json();

  /* --- sign it, do not hand over the key -------------------------------- */

  const expires = Math.floor(Date.now() / 1000) + SIGNATURE_TTL_SECONDS;
  const signature = await sha256Hex(`${libraryId}${apiKey}${expires}${guid}`);

  return json({
    videoId: guid,
    tus: {
      endpoint: TUS_ENDPOINT,
      headers: {
        AuthorizationSignature: signature,   // scoped to this video, this hour
        AuthorizationExpire: String(expires),
        VideoId: guid,
        LibraryId: String(libraryId),
      },
    },
  });
});
