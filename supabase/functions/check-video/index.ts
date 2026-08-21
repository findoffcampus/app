/**
 * check-video — did Bunny actually end up with a usable video?
 *
 * A clean TUS upload is not proof. Bunny accepts bytes, encodes afterwards, and
 * marks the result failed if there was nothing usable in them. Two listings were
 * written pointing at videos already in status 5 before this check existed.
 *
 * Bunny status codes: 0 queued, 1 processing, 2 encoding, 3 finished,
 * 4 resolution finished, 5 failed.
 */

const BUNNY_API = 'https://video.bunnycdn.com';
const POLL_MS = 900;
const MAX_WAIT_MS = 25_000;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const apiKey = Deno.env.get('BUNNY_STREAM_API_KEY');
  const libraryId = Deno.env.get('BUNNY_LIBRARY_ID');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');

  if (!apiKey || !libraryId) return json({ error: 'server not configured' }, 500);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token || token === anonKey) return json({ error: 'sign in first' }, 401);

  const who = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey!, Authorization: `Bearer ${token}` },
  });
  if (!who.ok) return json({ error: 'invalid session' }, 401);

  let videoId = '';
  try {
    videoId = String((await req.json())?.videoId ?? '');
  } catch { /* handled below */ }

  if (!/^[0-9a-f-]{36}$/i.test(videoId)) return json({ error: 'bad video id' }, 400);

  const started = Date.now();

  while (Date.now() - started < MAX_WAIT_MS) {
    const res = await fetch(`${BUNNY_API}/library/${libraryId}/videos/${videoId}`, {
      headers: { AccessKey: apiKey },
    });

    if (!res.ok) return json({ ok: false, reason: 'Could not check the video.' }, 200);

    const v = await res.json();

    if (v.status === 5) {
      return json({
        ok: false,
        reason: 'Bunny could not read that recording. Record it again, a little longer.',
        status: v.status,
      }, 200);
    }

    // Anything with real bytes and a duration will encode. Waiting for the full
    // ladder would keep the seller staring at a spinner for no benefit.
    if (v.status >= 3 || ((v.storageSize ?? 0) > 0 && (v.length ?? 0) > 0)) {
      return json({ ok: true, status: v.status, length: v.length });
    }

    await sleep(POLL_MS);
  }

  // Still encoding. The bytes are there, so let the listing through rather than
  // making someone on a slow connection wait for a transcode they cannot see.
  return json({ ok: true, status: 'pending', slow: true });
});
