const MAX_ENCODED_LEN = 4096;
const CHUNK_SIZE = 180;

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Encodes an upstream URL into CDN-safe base64url path segments (max 180 chars/segment)
 * so reverse proxies/CDNs like Bunny.net that ignore query strings still cache every
 * unique image/media asset under its own distinct cache key.
 */
export function encodeProxyTargetPath(rawUrl: string): string {
  const bytes = new TextEncoder().encode(rawUrl);
  const b64url = bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  if (b64url.length <= CHUNK_SIZE) return b64url;
  const parts: string[] = [];
  for (let i = 0; i < b64url.length; i += CHUNK_SIZE) {
    parts.push(b64url.slice(i, i + CHUNK_SIZE));
  }
  return parts.join('/');
}

/**
 * Decodes a base64url path (single or chunked segments) back into the original URL string.
 * Returns null for empty, oversized, or malformed inputs.
 */
export function decodeProxyTargetPath(rawSegmentPath: string): string | null {
  const pathOnly = String(rawSegmentPath || '').split('?')[0].replace(/^\/+|\/+$/g, '');
  if (!pathOnly) return null;
  const segments = pathOnly.split('/');
  for (const seg of segments) {
    if (!seg || !/^[A-Za-z0-9_-]+$/.test(seg)) return null;
  }
  const joined = segments.join('');
  if (joined.length === 0 || joined.length > MAX_ENCODED_LEN) return null;
  const padLen = (4 - (joined.length % 4)) % 4;
  const b64 = joined.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  try {
    const bytes = base64ToBytes(b64);
    const decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
    return decoded || null;
  } catch {
    return null;
  }
}
