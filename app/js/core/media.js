/**
 * Media provider adapter.
 *
 * The single place in the app that knows which video host is in use. Everything
 * else asks for a playback source or a poster and gets back a URL, so moving
 * from Cloudinary to Bunny is a config change here and nowhere else.
 *
 * A listing stores `{ provider, ... ids }`, never a delivery URL. The MVP stored
 * absolute Cloudinary URLs with transformation strings baked in, which is exactly
 * why it now has footage split across two accounts (dkkyqtyei and dthnmudwj) and
 * no clean way to move off either.
 */

/* ------------------------------------------------------------ cloudinary -- */

const cloudinary = {
  name: 'cloudinary',

  /**
   * Adaptive bitrate via Cloudinary's automatic streaming profile.
   * `sp_auto` produces a multi-rendition HLS ladder, so a weak connection steps
   * down instead of stalling — the MVP served one fixed 400px-wide MP4 and had
   * nothing to fall back to.
   */
  hls(m) {
    return `https://res.cloudinary.com/${m.cloud}/video/upload/sp_auto/${m.publicId}.m3u8`;
  },

  /** Progressive fallback for browsers where HLS cannot be used at all. */
  mp4(m) {
    return `https://res.cloudinary.com/${m.cloud}/video/upload/q_auto,vc_auto,f_mp4/${m.publicId}.mp4`;
  },

  /** Poster frame, taken one second in so it is never a black first frame. */
  poster(m, { width = 720 } = {}) {
    return `https://res.cloudinary.com/${m.cloud}/video/upload/so_1,w_${width},q_auto,f_jpg/${m.publicId}.jpg`;
  },
};

/* ----------------------------------------------------------------- bunny -- */

/**
 * Bunny Stream — the destination provider. Delivery shapes are stable and
 * documented here so the switch is a one-line change in config; the upload side
 * lands with the Edge Function in a later phase.
 */
const bunny = {
  name: 'bunny',

  hls(m) {
    return `https://vz-${m.library}.b-cdn.net/${m.guid}/playlist.m3u8`;
  },

  mp4(m) {
    // Bunny exposes fixed renditions alongside the HLS ladder.
    return `https://vz-${m.library}.b-cdn.net/${m.guid}/play_720p.mp4`;
  },

  poster(m) {
    return `https://vz-${m.library}.b-cdn.net/${m.guid}/thumbnail.jpg`;
  },
};

/* --------------------------------------------------------------- registry -- */

const PROVIDERS = { cloudinary, bunny };

/**
 * Resolve every delivery URL for one listing's media in a single call, so
 * callers never branch on provider themselves.
 *
 * @param {{provider: string}} media - the listing's stored media descriptor
 * @param {{posterWidth?: number}} [opts]
 * @returns {{hls: string|null, mp4: string, poster: string}}
 */
export function resolveMedia(media, opts = {}) {
  const provider = PROVIDERS[media?.provider];

  if (!provider) {
    throw new Error(`Unknown media provider: ${media?.provider}`);
  }

  return {
    hls: provider.hls(media),
    mp4: provider.mp4(media),
    poster: provider.poster(media, { width: opts.posterWidth ?? 720 }),
  };
}

export function providerNames() {
  return Object.keys(PROVIDERS);
}

/**
 * Where a listing's own cut images live.
 *
 * Returns null when the listing has none — older rows, or an upload where the
 * video landed but the images did not. Callers fall back to the host thumbnail.
 */
export function ownMedia(listing) {
  if (!listing?.sellerId || !listing?.media?.id) return { poster: null, sprite: null };

  const base = `${listing.sellerId}/${listing.media.id}`;

  return {
    poster: listing.hasPoster ? publicObjectUrl('listing-media', `${base}/poster.webp`) : null,
    sprite: listing.hasSprite ? publicObjectUrl('listing-media', `${base}/sprite.webp`) : null,
  };
}
