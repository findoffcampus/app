/**
 * Publishing a listing.
 *
 * Three things must land together: the video in Bunny, the images somewhere the
 * grid can read them, and the row in Postgres with the credits debited. The
 * order matters — the credit spend happens LAST, inside the same call that
 * creates the row, so a failed upload never costs anyone credits.
 *
 * The Bunny API key is never here. The browser asks an Edge Function for a
 * one-shot upload target; the function holds the key and creates the video
 * object. That is exactly what the old MVP got wrong with its unsigned
 * Cloudinary preset, where anyone could POST video into the account.
 */

import { CONFIG } from '../core/config.js';
import { authHeaders } from '../core/supabase.js';
import { insert, rpc, uploadObject } from '../core/supabase.js';
import { tusUpload } from './tus.js';

const FN_BASE = `${CONFIG.supabase.url}/functions/v1`;

export async function callFunction(name, body) {
  /* Must go through authHeaders(), not currentSession(), so the token is
     REFRESHED if it has expired. Reading the stored access token directly meant
     every Edge Function call started returning
     {"code":"UNAUTHORIZED_ASYMMETRIC_JWT","message":"Invalid JWT"} roughly an
     hour after sign-in — the gateway rejecting a stale token before the
     function ever ran. That broke listing uploads and spec extraction as well
     as partner videos, and it looked like a server fault rather than an expired
     session. */
  const res = await fetch(`${FN_BASE}/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(await authHeaders()),
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();

    // Keep the server's own words: a retired model id or a quota message is
    // the actionable part, and swallowing it cost three debugging rounds.
    try {
      const body = JSON.parse(text);
      const detail = body.detail ?? body.raw ?? body.message;
      if (body.error) {
        throw new Error(detail ? `${body.error}: ${String(detail).slice(0, 160)}` : body.error);
      }
    } catch (parsed) {
      if (parsed instanceof Error && parsed.message) throw parsed;
    }

    if (res.status === 404) throw new Error(`Service not deployed: ${name}`);
    if (res.status === 503) throw new Error('AI is not configured yet.');
    if (res.status === 429) throw new Error('Daily AI limit reached — add details by hand.');
    throw new Error(text || `Upload service failed (${res.status})`);
  }

  return res.json();
}

/**
 * @param {{clip: {blob: Blob, mime: string}, poster: {blob: Blob},
 *          draft: object, user: object}} args
 */
export async function uploadListing({ clip, poster, draft, user, onProgress, onStage }) {
  if (!user) throw new Error('Sign in to publish.');

  if (!clip?.blob?.size) throw new Error('That clip is empty. Record it again.');

  // 1. Ask the server for a signed, single-use upload target. It creates the
  //    Bunny video with the secret key and returns a signature scoped to that
  //    one video — the key itself never reaches the browser.
  onStage?.('Getting a slot for your video…');

  const { videoId, tus } = await callFunction('create-upload', {
    title: draft.title,
    contentType: clip.mime,
  });

  // 2. Video first, resumably. It is the big one and the most likely to fail,
  //    so nothing else happens until it has landed.
  onStage?.('Uploading your video…');

  await tusUpload({
    endpoint: tus.endpoint,
    headers: tus.headers,
    blob: clip.blob,
    metadata: { filetype: clip.mime, title: draft.title },
    onProgress,
  });

  // Bunny accepts the bytes and encodes afterwards, so a clean upload is not
  // proof of a usable video. Confirm before charging anyone or writing a row:
  // two earlier listings pointed at videos Bunny had already marked failed.
  onStage?.('Checking the video encoded…');

  const check = await callFunction('check-video', { videoId });
  if (!check.ok) {
    throw new Error(check.reason ?? 'The video did not upload properly. Try again.');
  }

  // 3. Then the images we cut on the device. Small, quick, and the grid cannot
  //    render without them — but if they fail the video is already safe, so the
  //    listing degrades to a plain poster rather than being lost.
  onStage?.('Saving your cover image…');

  const base = `${user.id}/${videoId}`;
  let hasPoster = false;

  try {
    await uploadObject('listing-media', `${base}/poster.webp`, poster.blob, 'image/webp');
    hasPoster = true;
  } catch (e) {
    console.warn('cover image did not store:', e.message);
  }

  // 4. Only now does it cost anything. A failed upload must never leave a
  //    seller charged for a listing that does not exist.
  onStage?.('Publishing…');

  const priceKey = `listing_${draft.size}`;
  await rpc('spend_credits', { price_key: priceKey, p_reason: 'listing' });

  const [row] = await insert('listings', [{
    seller_id: user.id,
    category: draft.category,
    title: draft.title.trim(),
    price: Number(draft.price),
    price_unit: 'item',
    condition: draft.condition || null,
    area: draft.area?.trim() || null,
    tags: [],
    description: draft.description?.trim() || null,
    specs: draft.specs ?? [],
    specs_reviewed: !!draft.specsReviewed,
    media_provider: 'bunny',
    media_id: videoId,
    card_size: draft.size,
    has_poster: hasPoster,
    status: 'available',
  }]);

  return row;
}
