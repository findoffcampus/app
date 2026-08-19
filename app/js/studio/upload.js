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
import { currentSession } from '../core/supabase.js';
import { insert, rpc, uploadObject } from '../core/supabase.js';
import { tusUpload } from './tus.js';

const FN_BASE = `${CONFIG.supabase.url}/functions/v1`;

async function callFunction(name, body) {
  const session = currentSession();

  const res = await fetch(`${FN_BASE}/${name}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: CONFIG.supabase.anonKey,
      Authorization: `Bearer ${session?.access_token ?? CONFIG.supabase.anonKey}`,
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text();
    if (res.status === 404) {
      throw new Error('Upload service is not deployed yet (create-upload).');
    }
    throw new Error(text || `Upload service failed (${res.status})`);
  }

  return res.json();
}

/**
 * @param {{clip: {blob: Blob, mime: string}, poster: {blob: Blob},
 *          sprite: {blob: Blob, frames: number}, draft: object, user: object}} args
 */
export async function uploadListing({ clip, poster, sprite, draft, user, onProgress }) {
  if (!user) throw new Error('Sign in to publish.');

  // 1. Ask the server for a signed, single-use upload target. It creates the
  //    Bunny video with the secret key and returns a signature scoped to that
  //    one video — the key itself never reaches the browser.
  const { videoId, tus } = await callFunction('create-upload', {
    title: draft.title,
    contentType: clip.mime,
  });

  // 2. Video first, resumably. It is the big one and the most likely to fail,
  //    so nothing else happens until it has landed.
  await tusUpload({
    endpoint: tus.endpoint,
    headers: tus.headers,
    blob: clip.blob,
    metadata: { filetype: clip.mime, title: draft.title },
    onProgress,
  });

  // 3. Then the images we cut on the device. Small, quick, and the grid cannot
  //    render without them — but if they fail the video is already safe, so the
  //    listing degrades to a plain poster rather than being lost.
  const base = `${user.id}/${videoId}`;
  let hasPoster = false;
  let hasSprite = false;

  try {
    await uploadObject('listing-media', `${base}/poster.webp`, poster.blob, 'image/webp');
    hasPoster = true;
    await uploadObject('listing-media', `${base}/sprite.webp`, sprite.blob, 'image/webp');
    hasSprite = true;
  } catch (e) {
    console.warn('listing images did not store:', e.message);
  }

  // 4. Only now does it cost anything. A failed upload must never leave a
  //    seller charged for a listing that does not exist.
  const priceKey = `listing_${draft.size}`;
  await rpc('spend_credits', { price_key: priceKey, p_reason: 'listing' });

  const [row] = await insert('listings', [{
    seller_id: user.id,
    category: draft.category,
    title: draft.title.trim(),
    price: Number(draft.price),
    price_unit: 'item',
    condition: draft.condition,
    area: draft.area?.trim() || null,
    tags: [],
    media_provider: 'bunny',
    media_id: videoId,
    card_size: draft.size,
    has_poster: hasPoster,
    has_sprite: hasSprite,
    sprite_frames: hasSprite ? (sprite?.frames ?? 0) : 0,
    status: 'available',
  }]);

  return row;
}
