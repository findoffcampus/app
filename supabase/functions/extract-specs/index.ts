/**
 * extract-specs — one line of plain English in, a spec table out.
 *
 * Runs once, at upload, for the seller. Buyers never call it, so browsing and
 * search never wait on a model. If it is slow or unavailable the studio simply
 * publishes the seller's own words: an AI outage must never stop the
 * marketplace taking listings.
 *
 * The Gemini key lives here and nowhere else.
 *
 * Deploy:
 *   supabase functions deploy extract-specs
 *   supabase secrets set GEMINI_API_KEY=...
 */

// Google retires model ids without warning — 2.0-flash returned a 404 telling
// us to move on. Kept in an env var so the next retirement is a dashboard
// change, not a redeploy.
const MODEL = Deno.env.get('GEMINI_MODEL') ?? 'gemini-3.6-flash';
const MAX_INPUT_CHARS = 300;
const DAILY_CALL_LIMIT = 40;

const CATEGORIES = [
  'electronics', 'appliances', 'furniture', 'books', 'fashion', 'housing',
  'roommate', 'other',
];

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

/**
 * A response schema, not a prompt asking nicely for JSON. Free-form output
 * would need parsing and would fail on the day a model wraps it in prose.
 */
const SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'Short product name, under 60 characters' },
    price: { type: 'integer', description: 'Naira amount if stated, else 0' },
    category: { type: 'string', enum: CATEGORIES },
    condition: { type: 'string', enum: ['new', 'fairly_used', 'used', 'not_applicable'] },
    specs: {
      type: 'array',
      description: 'One row per detail the seller actually stated',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string', description: 'Short field name, e.g. RAM, Size, Colour' },
          value: { type: 'string', description: 'The value, as the seller described it' },
        },
        required: ['label', 'value'],
      },
    },
  },
  required: ['title', 'category', 'specs'],
};

const SYSTEM = `You turn a Nigerian student's one-line marketplace description into a table.

Rules:
- Extract ONLY details the seller actually wrote. Never invent a specification,
  never guess a brand, never expand "8GB" into "8GB DDR4".
- Keep the seller's own words in values wherever possible.
- Naira may be written as 145k, 145,000, N145000 or #145000 — all mean 145000.
- If the item is not a physical good (a service, a room, food), use
  condition "not_applicable".
- Labels are short and title-case. Values are short.
- If something is unclear, leave it out rather than guessing.`;

/**
 * Parse JSON that may not be bare JSON.
 *
 * `responseMimeType: application/json` is a request, not a guarantee — models
 * still wrap output in markdown fences or add a sentence before it. Being
 * tolerant here costs a few lines and removes a whole class of failure.
 */
function parseLoosely(text: string): Record<string, unknown> | null {
  const attempts = [
    text,
    text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, ''),
  ];

  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first !== -1 && last > first) attempts.push(text.slice(first, last + 1));

  for (const candidate of attempts) {
    try {
      const out = JSON.parse(candidate.trim());
      if (out && typeof out === 'object') return out;
    } catch { /* try the next shape */ }
  }

  return null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);

  const apiKey = Deno.env.get('GEMINI_API_KEY');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!apiKey) return json({ error: 'ai not configured' }, 503);

  /* --- who is asking ---------------------------------------------------- */

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token || token === anonKey) return json({ error: 'sign in first' }, 401);

  const who = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey!, Authorization: `Bearer ${token}` },
  });
  if (!who.ok) return json({ error: 'invalid session' }, 401);

  const user = await who.json();

  /* --- rate limit ------------------------------------------------------
     A client loop could otherwise run up a bill on a free tier. Counted
     server-side, per user, per day. */

  if (serviceKey) {
    const bump = await fetch(`${supabaseUrl}/rest/v1/rpc/bump_ai_usage`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ p_user_id: user.id, p_limit: DAILY_CALL_LIMIT }),
    });

    if (bump.ok && (await bump.json()) === false) {
      return json({ error: 'daily limit reached', retryTomorrow: true }, 429);
    }
  }

  /* --- the description -------------------------------------------------- */

  let text = '';
  try {
    const body = await req.json();
    text = String(body?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_INPUT_CHARS);
  } catch { /* handled below */ }

  if (text.length < 4) return json({ error: 'describe it first' }, 400);

  /* --- ask ------------------------------------------------------------- */

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: SCHEMA,
          temperature: 0.1,          // extraction, not creativity

          // Gemini 3.x reasons before answering, and that reasoning is charged
          // against THIS budget. Measured on a real listing: 614 tokens of
          // thinking for 53 tokens of answer. A 500 cap left one token for the
          // reply, so it emitted `{"` and stopped — which surfaced as
          // "unreadable result" rather than as the truncation it was.
          maxOutputTokens: 2048,
        },
      }),
    },
  );

  if (!res.ok) {
    // The studio falls back to the plain description on any failure, so this is
    // reported rather than retried. Google's own message is passed through
    // because it is usually the actionable part (a retired model id, a quota).
    let detail = (await res.text()).slice(0, 400);
    try { detail = JSON.parse(detail)?.error?.message ?? detail; } catch { /* raw */ }
    return json({ error: 'extraction failed', detail, model: MODEL }, 502);
  }

  const data = await res.json();

  // The text can arrive in any part, and some models split it across several.
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  const raw = parts.map((p: { text?: string }) => p?.text ?? '').join('').trim();

  const finish = data?.candidates?.[0]?.finishReason;

  // Name truncation for what it is. Debugging this as a parse failure cost
  // several rounds.
  if (finish === 'MAX_TOKENS') {
    return json({
      error: 'reply was cut short',
      detail: 'The model ran out of room. Shorten the description and try again.',
      thinking: data?.usageMetadata?.thoughtsTokenCount,
    }, 502);
  }

  if (!raw) {
    return json({
      error: 'no result',
      finishReason: finish,
      detail: JSON.stringify(data).slice(0, 300),
    }, 502);
  }

  const parsed = parseLoosely(raw);

  if (!parsed) {
    // Say what actually came back. Swallowing this is what made the last
    // failure take three rounds to identify.
    return json({ error: 'unreadable result', model: MODEL, raw: raw.slice(0, 300) }, 502);
  }

  // Trim to something the UI can render without a scroll.
  if (Array.isArray(parsed.specs)) parsed.specs = parsed.specs.slice(0, 10);
  if (parsed.condition === 'not_applicable') parsed.condition = null;

  return json({ ...parsed, source: text });
});
