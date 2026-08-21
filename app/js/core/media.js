/**
 * Media provider adapter.
 *
 * The single place in the app that knows which video host is in use. Everything
 * else asks for a playback source, a poster or a warm-up URL and gets back a URL, so moving
 * from Cloudinary to Bunny is a config change here and nowhere else.
 *
 * A listing stores `{ provider, ... ids }`, never a delivery URL. The MVP stored
 * absolute Cloudinary URLs with transformation strings baked in, which is exactly
 * why it now has footage split across two accounts (dkkyqtyei and dthnmudwj) and
 * no clean way to move off either.
 */
import { CONFIG } from './config.js';
import { publicObjectUrl } from './supabase.js';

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
 * The rung a grid tile plays and warms.
 *
 * Read by BOTH `bunny.tile()` and `bunny.warm()` so the two can never drift
 * apart — warming one quality and then playing another would download the
 * opening twice and make the handover feel like a cold start.
 */
const TILE_QUALITY = '240p';

/**
 * Bunny Stream — the destination provider. Delivery shapes are stable and
 * documented here so the switch is a one-line change in config; the upload side
 * lands with the Edge Function in a later phase.
 */
const bunny = {
  name: 'bunny',

  /**
   * A listing stores only `{ provider: 'bunny', id }`. The host is config, not
   * data — that is the whole point of never persisting URLs.
   *
   * This previously read `m.library` and `m.guid`, which no row has ever had,
   * so every Bunny URL resolved to `https://vz-undefined.b-cdn.net/undefined/…`
   * and nothing played. The poster still showed because that comes from our own
   * storage, which made it look like a video problem rather than a URL one.
   */
  hls(m) {
    return `https://${CONFIG.bunny.cdnHost}/${m.id}/playlist.m3u8`;
  },

  mp4(m) {
    // Fallback for anything that cannot do HLS even with hls.js.
    return `https://${CONFIG.bunny.cdnHost}/${m.id}/play_480p.mp4`;
  },

  poster(m) {
    // Full-resolution and ~18 KB measured; `ownMedia()` has a tile-sized one at
    // ~5 KB and callers should prefer it. This is the fallback.
    return `https://${CONFIG.bunny.cdnHost}/${m.id}/thumbnail.jpg`;
  },

  /**
   * ONE rung, addressed directly, for playback inside a grid tile.
   *
   * The master playlist is deliberately NOT used here. Handing a player the
   * full ladder lets its ABR climb, and measured on a real device it climbs
   * all the way to the top:
   *
   *     tile video box     177 × 194 CSS px
   *     devicePixelRatio   2.75
   *     capLevelToPlayerSize asks for 487 × 534 device px
   *     the only rung that covers 534 is 720p
   *
   * So `capLevelToPlayerSize` — which reads as a safety net — actually SELECTS
   * the largest rendition on exactly the high-DPR phones our users carry.
   * Measured against this CDN, per four-second segment:
   *
   *     240p   72–105 KB          720p   413–527 KB
   *
   * Six times the data for a picture 177 CSS pixels wide. A tile is a preview;
   * the lightbox is the viewing surface and still gets the whole ladder.
   *
   * There is no ABR to lose, either: one rung means no bandwidth estimation,
   * no level switching, and no rebuffer while a player changes its mind.
   */
  tile(m) {
    return `https://${CONFIG.bunny.cdnHost}/${m.id}/${TILE_QUALITY}/video.m3u8`;
  },

  /**
   * The three URLs that have to arrive before a clip can start playing.
   *
   * Derived from Bunny's layout rather than read out of the playlists, because
   * parsing them would cost two round trips before we even know what to ask
   * for — and on a slow connection round trips hurt more than kilobytes. The
   * shape is `{guid}/{quality}/video{n}.ts` and has been stable throughout.
   *
   * The quality MUST be the same rung `tile()` plays, or the warm is wasted —
   * we would pull 82 KB into the cache and then ask for a different file. That
   * is why both read TILE_QUALITY rather than each carrying its own default.
   *
   * If Bunny ever renames these the fetch simply 404s and playback falls back
   * to loading on demand, which is what it does today.
   */
  warm(m, { quality = TILE_QUALITY } = {}) {
    const base = `https://${CONFIG.bunny.cdnHost}/${m.id}`;
    return {
      master: `${base}/playlist.m3u8`,
      variant: `${base}/${quality}/video.m3u8`,
      segment: `${base}/${quality}/video0.ts`,
    };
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

/**
 * Playback sources for a GRID TILE, capped to one small rung.
 *
 * Separate from `resolveMedia` on purpose. The lightbox is a real viewing
 * surface and wants the whole adaptive ladder; a 177-pixel tile wants the
 * cheapest thing that is genuinely the video, and wants no ABR at all.
 *
 * Providers that cannot address a single rung — Cloudinary generates its ladder
 * on first request, so there is no stable per-rung URL — fall back to the
 * master playlist and keep today's behaviour.
 */
export function tileMedia(media) {
  const provider = PROVIDERS[media?.provider];

  if (!provider) {
    throw new Error(`Unknown media provider: ${media?.provider}`);
  }

  return {
    hls: provider.tile ? provider.tile(media) : provider.hls(media),
    mp4: provider.mp4(media),
    /* True when `hls` is a single rendition rather than a master playlist, so
       the player knows there is nothing for ABR to do. */
    single: !!provider.tile,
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
  if (!listing?.sellerId || !listing?.media?.id) return { poster: null };

  const base = `${listing.sellerId}/${listing.media.id}`;

  return {
    poster: listing.hasPoster
      ? publicObjectUrl('listing-media', `${base}/poster.webp`)
      : null,
  };
}

/**
 * The URLs worth fetching early so a clip can start the instant it is asked
 * for. Null when the provider has no meaningful warm path.
 *
 * Cloudinary returns null deliberately: its HLS is generated on first request,
 * so a speculative fetch would pay for a transformation nobody watched.
 */
export function warmUrls(media) {
  const provider = PROVIDERS[media?.provider];
  return provider?.warm ? provider.warm(media) : null;
}
