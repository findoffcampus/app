/**
 * Minimal TUS client.
 *
 * Resumable uploads matter more here than almost anywhere else: a seller on
 * unstable mobile data whose upload dies at 90% does not try again, they stop
 * selling. TUS lets a broken upload continue from the byte it reached rather
 * than starting over.
 *
 * The official tus-js-client is ~14 KB gzipped and carries parallel uploads,
 * pluggable storage and retry policies we do not use. This is the subset that
 * matters — create, patch in chunks, resume from HEAD — in about a hundred
 * lines, and it keeps the vanilla constraint intact.
 */

const CHUNK_SIZE = 512 * 1024;      // small enough that a drop loses little
const TUS_VERSION = '1.0.0';

/** TUS wants metadata as base64 pairs. */
function encodeMetadata(meta) {
  return Object.entries(meta)
    .map(([k, v]) => `${k} ${btoa(unescape(encodeURIComponent(String(v))))}`)
    .join(',');
}

/**
 * @param {object} args
 * @param {string} args.endpoint
 * @param {Record<string,string>} args.headers  signed headers from the server
 * @param {Blob} args.blob
 * @param {Record<string,string>} [args.metadata]
 * @param {(fraction:number)=>void} [args.onProgress]
 * @returns {Promise<void>}
 */
export async function tusUpload({ endpoint, headers, blob, metadata = {}, onProgress }) {
  // 1. Create the upload and get back somewhere to send bytes.
  const create = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...headers,
      'Tus-Resumable': TUS_VERSION,
      'Upload-Length': String(blob.size),
      'Upload-Metadata': encodeMetadata(metadata),
    },
  });

  if (!create.ok && create.status !== 201) {
    throw new Error(`upload could not start (${create.status})`);
  }

  const location = create.headers.get('Location');
  if (!location) throw new Error('upload server did not say where to send the file');

  const url = new URL(location, endpoint).toString();

  // 2. Send it a chunk at a time, asking where we are if anything breaks.
  let offset = 0;

  while (offset < blob.size) {
    const end = Math.min(offset + CHUNK_SIZE, blob.size);

    let res;
    try {
      res = await fetch(url, {
        method: 'PATCH',
        headers: {
          ...headers,
          'Tus-Resumable': TUS_VERSION,
          'Upload-Offset': String(offset),
          'Content-Type': 'application/offset+octet-stream',
        },
        body: blob.slice(offset, end),
      });
    } catch {
      // Network dropped mid-chunk. Ask the server how much it actually kept
      // and carry on from there rather than restarting.
      offset = await resumeOffset(url, headers);
      continue;
    }

    if (res.status === 409 || res.status === 460) {
      offset = await resumeOffset(url, headers);   // we disagreed about position
      continue;
    }

    if (!res.ok) throw new Error(`upload failed (${res.status})`);

    offset = Number(res.headers.get('Upload-Offset') ?? end);
    onProgress?.(offset / blob.size);
  }
}

async function resumeOffset(url, headers) {
  const res = await fetch(url, {
    method: 'HEAD',
    headers: { ...headers, 'Tus-Resumable': TUS_VERSION },
  });

  if (!res.ok) throw new Error('lost the upload; please try again');
  return Number(res.headers.get('Upload-Offset') ?? 0);
}
