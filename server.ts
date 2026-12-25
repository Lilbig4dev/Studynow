import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import os from 'node:os';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  resolveSafeUpstreamUrl,
  isAllowedSoundboardMediaUrl,
  isAllowedPlayTabThumbUrl,
  extractBasketInnerSrc,
  extractDosZoneSpecialRedirect,
  extractPlayTabInnerSrc,
  patchPlayTabPs2Js,
  rewriteGameHtml,
  isValidSource,
  isIsolatedHostSource,
  type GameSourceId,
} from './src/utils/htmlRewriter.ts';
import {
  isLethalApeGame,
  injectLethalApeOwnerPanel,
} from './src/utils/lethalApeOwnerEngine.ts';
import { attachDevscordWebSocketServer } from './src/server/devscordWsServer.ts';
import { AuthStore, type AuthUser } from './src/server/authStore.ts';
import { attachPresenceWebSocketServer } from './src/server/presenceWsServer.ts';
import { attachLillaWebSocketServer } from './src/server/lillaWsServer.ts';
import { fetchBlueifyLyrics, type BlueifyLyricsPayload } from './src/server/blueifyLyrics.ts';
import {
  buildUpstreamActionParams,
  decodeSoundboardCursor,
  detectAudioContentType,
  extractNextCursor,
  normalizeSoundboardResult,
  resolveAudioByteRange,
  type SoundboardFilter,
} from './src/server/soundboardApi.ts';
import { SoundboardStore } from './src/server/soundboardStore.ts';
import { attachSoundboardWebSocketServer } from './src/server/soundboardWsServer.ts';
import { attachFrogRuntimeRoutes, attachFrogWispBridge } from './src/server/frogWispBridge.ts';
import { buildEmuPlayerHtml } from './src/server/emuPlayerHtml.ts';
import { buildDosExePlayerHtml } from './src/server/dosExePlayerHtml.ts';
import {
  GAME_FRAME_ISOLATION_HEADERS,
  getTopLevelIsolationHeaders,
} from './src/server/isolationHeaders.ts';
import {
  expectedRangeLength,
  isImmutableBinaryAssetPath,
  parseByteRange,
} from './src/server/rangeUtils.ts';
import { decodeProxyTargetPath } from './src/utils/proxyPathCodec.ts';
import { isAllowedVideoUrl, parseVideoLink } from './src/utils/videoLinkParser.ts';
import {
  fetchYouTubeChannel,
  fetchYouTubeComments,
  fetchYouTubeFeed,
  fetchYouTubeSearch,
  fetchYouTubeSubscriptions,
  fetchYouTubeSuggestions,
  fetchYouTubeWatch,
  isAllowedYouTubeImageUrl,
  isValidChannelId,
  isValidYouTubeId,
  type YouTubeFeedCategory,
  type YouTubeSearchFilter,
} from './src/server/youtubeApi.ts';

import {
  fetchTikTokComments,
  fetchTikTokCreatorProfile,
  fetchTikTokFeed,
  fetchTikTokSearch,
  fetchTikTokVideo,
  isAllowedTikTokImageUrl,
  isAllowedTikTokMediaUrl,
  isAllowedTikTokVideoUrl,
  isValidTikTokId,
  sanitizeTikTokHandle,
  TIKTOK_CATEGORY_TAGS,
  type TikTokFeedCategory,
} from './src/server/tiktokApi.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const PUBLIC_DATA_DIR = path.resolve(__dirname, 'public', 'data');
const DIST_DATA_DIR = path.resolve(__dirname, 'dist', 'data');
let catalogBuildPromise: Promise<void> | null = null;

function findDataFile(fileName: string): string | null {
  const pub = path.join(PUBLIC_DATA_DIR, fileName);
  if (fs.existsSync(pub)) return pub;
  const distFile = path.join(DIST_DATA_DIR, fileName);
  if (fs.existsSync(distFile)) return distFile;
  return null;
}

function ensureCatalogFiles(): Promise<void> {
  if (findDataFile('catalog.json') && findDataFile('soundboard-seed.json')) {
    return Promise.resolve();
  }
  if (catalogBuildPromise) return catalogBuildPromise;

  const scriptPath = path.resolve(__dirname, 'scripts', 'import-catalog.mjs');
  catalogBuildPromise = new Promise<void>((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      cwd: __dirname,
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Catalog import exited with code ${code}`));
    });
  }).finally(() => {
    catalogBuildPromise = null;
  });

  return catalogBuildPromise;
}

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const ALLOWED_SB_FILTERS = new Set(['all_time', 'hot', 'recent']);
const ALLOWED_SB_CATEGORIES = new Set([
  '',
  'memes',
  'games',
  'music',
  'movies',
  'sfx',
  'anime',
  'politics',
  'pranks',
  'reactions',
  'sports',
  'television',
  'tiktok',
  'viral',
]);

// Bounded in-memory LRU cache for thumbnails & preview images (max 500 items)
const IMAGE_CACHE_MAX = 500;
const imageCache = new Map<string, { buf: Buffer; contentType: string }>();

function getCachedImage(key: string) {
  const hit = imageCache.get(key);
  if (!hit) return null;
  imageCache.delete(key);
  imageCache.set(key, hit);
  return hit;
}

function setCachedImage(key: string, buf: Buffer, contentType: string) {
  if (buf.byteLength > 300 * 1024) return;
  if (imageCache.size >= IMAGE_CACHE_MAX) {
    const oldestKey = imageCache.keys().next().value;
    if (oldestKey) imageCache.delete(oldestKey);
  }
  imageCache.set(key, { buf, contentType });
}

// Fast bounded caches for DOS Zone standalone HTML, js-dos v8 engine, and small .jsdos bundles
const DOSZONE_HTML_TTL_MS = 60 * 60 * 1000;
const DOSZONE_HTML_MAX = 400;
const dosZoneHtmlCache = new Map<string, { html?: string; redirect?: string; expiresAt: number }>();

function getCachedDosZonePage(key: string) {
  const hit = dosZoneHtmlCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    dosZoneHtmlCache.delete(key);
    return null;
  }
  dosZoneHtmlCache.delete(key);
  dosZoneHtmlCache.set(key, hit);
  return hit;
}

function setCachedDosZonePage(key: string, entry: { html?: string; redirect?: string }) {
  if (dosZoneHtmlCache.size >= DOSZONE_HTML_MAX) {
    const oldest = dosZoneHtmlCache.keys().next().value;
    if (oldest) dosZoneHtmlCache.delete(oldest);
  }
  dosZoneHtmlCache.set(key, { ...entry, expiresAt: Date.now() + DOSZONE_HTML_TTL_MS });
}

interface CachedBinaryAsset {
  buf: Buffer;
  contentType: string;
}

const DOSZONE_ENGINE_MAX_BYTES = 120 * 1024 * 1024;
const DOSZONE_ENGINE_ITEM_MAX_BYTES = 24 * 1024 * 1024;
const dosZoneEngineCache = new Map<string, CachedBinaryAsset>();
let dosZoneEngineBytes = 0;

function getCachedEngineAsset(key: string): CachedBinaryAsset | null {
  const hit = dosZoneEngineCache.get(key);
  if (!hit) return null;
  dosZoneEngineCache.delete(key);
  dosZoneEngineCache.set(key, hit);
  return hit;
}

function setCachedEngineAsset(key: string, buf: Buffer, contentType: string) {
  if (buf.byteLength > DOSZONE_ENGINE_ITEM_MAX_BYTES) return;
  const prev = dosZoneEngineCache.get(key);
  if (prev) {
    dosZoneEngineBytes -= prev.buf.byteLength;
    dosZoneEngineCache.delete(key);
  }
  while (dosZoneEngineBytes + buf.byteLength > DOSZONE_ENGINE_MAX_BYTES && dosZoneEngineCache.size > 0) {
    const oldestKey = dosZoneEngineCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = dosZoneEngineCache.get(oldestKey);
    if (evicted) dosZoneEngineBytes -= evicted.buf.byteLength;
    dosZoneEngineCache.delete(oldestKey);
  }
  dosZoneEngineCache.set(key, { buf, contentType });
  dosZoneEngineBytes += buf.byteLength;
}

const DOSZONE_BUNDLE_MAX_ITEM_BYTES = 16 * 1024 * 1024;
const DOSZONE_BUNDLE_MAX_TOTAL_BYTES = 160 * 1024 * 1024;
const dosZoneBundleCache = new Map<string, CachedBinaryAsset>();
let dosZoneBundleBytes = 0;

function getCachedBundleAsset(key: string): CachedBinaryAsset | null {
  const hit = dosZoneBundleCache.get(key);
  if (!hit) return null;
  dosZoneBundleCache.delete(key);
  dosZoneBundleCache.set(key, hit);
  return hit;
}

function setCachedBundleAsset(key: string, buf: Buffer, contentType: string) {
  if (buf.byteLength > DOSZONE_BUNDLE_MAX_ITEM_BYTES) return;
  const prev = dosZoneBundleCache.get(key);
  if (prev) {
    dosZoneBundleBytes -= prev.buf.byteLength;
    dosZoneBundleCache.delete(key);
  }
  while (dosZoneBundleBytes + buf.byteLength > DOSZONE_BUNDLE_MAX_TOTAL_BYTES && dosZoneBundleCache.size > 0) {
    const oldestKey = dosZoneBundleCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = dosZoneBundleCache.get(oldestKey);
    if (evicted) dosZoneBundleBytes -= evicted.buf.byteLength;
    dosZoneBundleCache.delete(oldestKey);
  }
  dosZoneBundleCache.set(key, { buf, contentType });
  dosZoneBundleBytes += buf.byteLength;
}

// Bounded in-memory LRU cache for verified byte-range slices (e.g. Boxedwine64 512 KB blocks)
const RANGE_CHUNK_MAX_ITEM_BYTES = 4 * 1024 * 1024;
const RANGE_CHUNK_MAX_TOTAL_BYTES = 128 * 1024 * 1024;
const rangeChunkCache = new Map<string, { buf: Buffer; contentType: string; contentRange: string; status: number }>();
let rangeChunkBytes = 0;

function getCachedRangeChunk(key: string) {
  const hit = rangeChunkCache.get(key);
  if (!hit) return null;
  rangeChunkCache.delete(key);
  rangeChunkCache.set(key, hit);
  return hit;
}

function setCachedRangeChunk(
  key: string,
  entry: { buf: Buffer; contentType: string; contentRange: string; status: number }
) {
  if (entry.buf.byteLength > RANGE_CHUNK_MAX_ITEM_BYTES) return;
  const prev = rangeChunkCache.get(key);
  if (prev) {
    rangeChunkBytes -= prev.buf.byteLength;
    rangeChunkCache.delete(key);
  }
  while (rangeChunkBytes + entry.buf.byteLength > RANGE_CHUNK_MAX_TOTAL_BYTES && rangeChunkCache.size > 0) {
    const oldestKey = rangeChunkCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = rangeChunkCache.get(oldestKey);
    if (evicted) rangeChunkBytes -= evicted.buf.byteLength;
    rangeChunkCache.delete(oldestKey);
  }
  rangeChunkCache.set(key, entry);
  rangeChunkBytes += entry.buf.byteLength;
}

function resolveBinaryContentType(
  source: GameSourceId,
  cleanPath: string,
  upstreamType: string,
  upstreamEncoding?: string | null
): string {
  const pathOnly = cleanPath.split('?')[0].toLowerCase();
  const isGzipEncoded = (upstreamEncoding || '').toLowerCase().includes('gzip');
  if (
    pathOnly.endsWith('.wasm') ||
    pathOnly.endsWith('.wasm.ea') ||
    (!isGzipEncoded && pathOnly.endsWith('.wasm.gz'))
  ) {
    return 'application/wasm';
  }
  if (
    pathOnly.endsWith('.js') ||
    pathOnly.endsWith('.js.ea') ||
    pathOnly.endsWith('.mjs') ||
    (!isGzipEncoded && pathOnly.endsWith('.js.gz'))
  ) {
    return 'application/javascript; charset=utf-8';
  }
  if (!isGzipEncoded && pathOnly.endsWith('.data.gz')) return 'application/octet-stream';
  if (pathOnly.endsWith('.css')) return 'text/css; charset=utf-8';
  if (pathOnly.endsWith('.json')) return 'application/json; charset=utf-8';
  if (pathOnly.endsWith('.jsdos') || pathOnly.endsWith('.zip')) return 'application/zip';
  if (source === 'truffled' && pathOnly.endsWith('.data')) return 'application/octet-stream';
  return upstreamType || 'application/octet-stream';
}

const CORE_JSDOS_FILES = [
  '/js-dos/latest/js-dos.css',
  '/js-dos/latest/js-dos.js.ea',
  '/js-dos/latest/emulators/emulators.js.ea',
  '/js-dos/latest/emulators/wlibzip.js.ea',
  '/js-dos/latest/emulators/wlibzip.wasm.ea',
  '/js-dos/latest/emulators/wdosbox.js.ea',
  '/js-dos/latest/emulators/wdosbox.wasm.ea',
  '/js-dos/latest/emulators/wdosbox-x.js.ea',
  '/js-dos/latest/emulators/wdosbox-x.wasm.ea',
];

async function warmDosZoneEngine() {
  await Promise.allSettled(
    CORE_JSDOS_FILES.map(async (assetPath) => {
      const target = resolveSafeUpstreamUrl('doszone-br', assetPath);
      if (!target || getCachedEngineAsset(target.cleanPath)) return;
      const res = await fetch(target.url, {
        headers: upstreamHeaders('doszone-br'),
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return;
      const buf = Buffer.from(await res.arrayBuffer());
      const ct = resolveBinaryContentType('doszone-br', target.cleanPath, res.headers.get('content-type') || '');
      setCachedEngineAsset(target.cleanPath, buf, ct);
    })
  );
}

const CORE_BOXEDWINE_FILES = [
  '/Boxedwine64/boxedwine.css',
  '/Boxedwine64/wine64-launcher.js',
  '/Boxedwine64/boxedwine64.js',
  '/Boxedwine64/boxedwine64.wasm',
  '/Boxedwine64/wine64.zip.manifest.json',
  '/Boxedwine64/wine32.zip.manifest.json',
  '/Boxedwine64/glibc-rootfs64.zip',
  '/Boxedwine64/prefix64.zip',
];

async function warmBoxedWineEngine() {
  await Promise.allSettled(
    CORE_BOXEDWINE_FILES.map(async (assetPath) => {
      const cacheKey = `bw64:${assetPath}`;
      const target = resolveSafeUpstreamUrl('boxedwine64', assetPath);
      if (!target || getCachedEngineAsset(cacheKey)) return;
      const res = await fetch(target.url, {
        headers: upstreamHeaders('boxedwine64'),
        redirect: 'follow',
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) return;
      const buf = Buffer.from(await res.arrayBuffer());
      const ct = resolveBinaryContentType('boxedwine64', target.cleanPath, res.headers.get('content-type') || '');
      setCachedEngineAsset(cacheKey, buf, ct);
    })
  );
}

function upstreamHeaders(source: GameSourceId, reqHeaders?: express.Request['headers']): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': UA,
    Accept: '*/*',
  };
  if (source === 'basket') {
    headers.Cookie = 'kiwi_basket_unlocked=1';
  }
  if (
    source === 'doszone' ||
    source === 'doszone-cdn' ||
    source === 'doszone-br' ||
    source === 'doszone-uploads'
  ) {
    headers.Origin = 'https://dos.zone';
    headers.Referer = 'https://dos.zone/';
  }
  if (source === 'playtab') {
    headers.Origin = 'https://bigpicture.playtab.fun';
    headers.Referer = 'https://bigpicture.playtab.fun/';
  } else if (source === 'playtab-play') {
    headers.Origin = 'https://play.playtab.fun';
    headers.Referer = 'https://play.playtab.fun/';
  } else if (source === 'playtab-ps2') {
    headers.Origin = 'https://ps2.playtab.fun';
    headers.Referer = 'https://ps2.playtab.fun/';
  } else if (source === 'fiveplay-gta5') {
    headers.Origin = 'https://v2.fiveplay.lol';
    headers.Referer = 'https://v2.fiveplay.lol/';
  } else if (source === 'playgta5') {
    headers.Origin = 'https://playgta5.com';
    headers.Referer = 'https://playgta5.com/';
  } else if (source === 'rabisco-gtavc') {
    headers.Origin = 'https://gta.rabisco.net';
    headers.Referer = 'https://gta.rabisco.net/';
  } else if (source === 'nowgg' || source === 'nowgg-cdn') {
    headers.Origin = 'https://now.gg';
    headers.Referer = 'https://now.gg/';
    headers['User-Agent'] =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
  }
  if (reqHeaders?.range && typeof reqHeaders.range === 'string') {
    headers.Range = reqHeaders.range;
    headers['Accept-Encoding'] = 'identity';
  }
  return headers;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    const p = req.path || '/';
    if (p === '/emu-player' || p === '/dos-exe-player') {
      // Universal WebKit/iOS Chrome/Safari/Firefox/Chromium isolation for emulator frames
      for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
        res.setHeader(k, v);
      }
    } else if (p.startsWith('/host/')) {
      const hostParts = p.slice('/host/'.length);
      const slashIdx = hostParts.indexOf('/');
      const sourceName = slashIdx >= 0 ? hostParts.slice(0, slashIdx) : hostParts;
      const restPath = slashIdx >= 0 ? hostParts.slice(slashIdx) : '/';
      if (isValidSource(sourceName) && isIsolatedHostSource(sourceName, restPath)) {
        for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
          res.setHeader(k, v);
        }
      } else {
        // Keep CORP: cross-origin without forcing COEP: require-corp so external/CDN PlayTab
        // and HTML5 games load third-party assets cleanly across Chrome, Safari, and iOS.
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      }
    } else if (p.startsWith('/7f5m14/')) {
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    } else if (p === '/' || p === '/index.html' || (!p.startsWith('/api/') && !path.extname(p))) {
      // Top-level app shell leaves COEP off by default so YouTube/TikTok embeds play
      // natively across Chrome, Safari, and iOS without credentialless restrictions.
      // When ?isolated=1 is active (e.g. Boxedwine64 Wine WASM), apply full COOP/COEP headers.
      res.vary('User-Agent');
      if (req.query.isolated === '1') {
        const headers = getTopLevelIsolationHeaders(req.headers['user-agent']);
        for (const [k, v] of Object.entries(headers)) {
          res.setHeader(k, v);
        }
      } else {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      }
    } else {
      // Ensure static JS/CSS/WASM/JSON/data/thumbs load cleanly under COEP: require-corp
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    }
    next();
  });
  const httpServer = http.createServer(app);
  const authStore = new AuthStore();
  const SESSION_COOKIE = 'studymath_session';
  const devscordWs = attachDevscordWebSocketServer(httpServer, undefined, authStore, SESSION_COOKIE);
  const presenceWs = attachPresenceWebSocketServer(httpServer, authStore, SESSION_COOKIE);
  attachLillaWebSocketServer(httpServer, authStore, SESSION_COOKIE);
  const soundboardStore = new SoundboardStore();
  const soundboardWs = attachSoundboardWebSocketServer(httpServer);
  attachFrogWispBridge(httpServer);
  attachFrogRuntimeRoutes(app);

  // Security helpers for auth & owner routes
  const parseCookie = (header: string | undefined, name: string): string | null => {
    if (!header) return null;
    for (const part of header.split(';')) {
      const idx = part.indexOf('=');
      if (idx === -1) continue;
      if (part.slice(0, idx).trim() === name) {
        return decodeURIComponent(part.slice(idx + 1).trim());
      }
    }
    return null;
  };

  const extractSessionToken = (req: express.Request): string | null => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      const bearer = authHeader.slice(7).trim();
      if (bearer) return bearer;
    }
    return parseCookie(req.headers.cookie, SESSION_COOKIE);
  };

  const isHttpsRequest = (req: express.Request): boolean => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(req.secure || req.protocol === 'https' || forwardedProto === 'https');
  };

  const setSessionCookie = (req: express.Request, res: express.Response, token: string) => {
    if (isHttpsRequest(req)) {
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${30 * 24 * 3600}; HttpOnly; Secure; SameSite=None; Partitioned`
      );
    } else {
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${30 * 24 * 3600}; HttpOnly; SameSite=Lax`
      );
    }
  };

  const clearSessionCookie = (req: express.Request, res: express.Response) => {
    if (isHttpsRequest(req)) {
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
      );
    } else {
      res.setHeader(
        'Set-Cookie',
        `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
      );
    }
  };

  const isSameOriginOrCustomHeader = (req: express.Request): boolean => {
    if (req.headers['x-requested-with'] === 'StudyMath') {
      return true;
    }
    const origin = req.headers.origin;
    if (!origin || typeof origin !== 'string') return false;
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      return Boolean(rawHost && originHost === rawHost);
    } catch {
      return false;
    }
  };

  const noStorePrivate = (_req: express.Request, res: express.Response, next: express.NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    next();
  };

  const requireCsrf = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!isSameOriginOrCustomHeader(req)) {
      res.status(403).json({ error: 'Cross-origin request rejected.' });
      return;
    }
    next();
  };

  const authRateMap = new Map<string, { count: number; resetAt: number }>();
  const authRateLimit = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown');
    const bucket = authRateMap.get(ip);
    if (!bucket || bucket.resetAt <= now) {
      authRateMap.set(ip, { count: 1, resetAt: now + 60_000 });
      if (authRateMap.size > 5000) {
        for (const [k, v] of authRateMap.entries()) {
          if (v.resetAt <= now) authRateMap.delete(k);
        }
      }
      next();
      return;
    }
    if (bucket.count >= 30) {
      res.status(429).json({ error: 'Too many attempts. Please wait a minute and try again.' });
      return;
    }
    bucket.count++;
    next();
  };

  const authJsonParser = express.json({ limit: '512kb' });

  const getAuthedUser = (req: express.Request): AuthUser | null => {
    return authStore.verifySession(extractSessionToken(req));
  };

  const requireAuth = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = getAuthedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Please sign in first.' });
      return;
    }
    (req as express.Request & { authUser?: AuthUser }).authUser = user;
    next();
  };

  const requireOwner = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = getAuthedUser(req);
    if (!user) {
      res.status(401).json({ error: 'Please sign in first.' });
      return;
    }
    if (!user.isOwner) {
      res.status(403).json({ error: 'Owner access required.' });
      return;
    }
    (req as express.Request & { authUser?: AuthUser }).authUser = user;
    next();
  };

  // --- Auth & Real-Time Presence API ---
  app.get('/api/presence/count', noStorePrivate, (_req, res) => {
    res.json({ onlineCount: presenceWs.getOnlineCount() });
  });

  app.get('/api/auth/me', noStorePrivate, (req, res) => {
    const token = extractSessionToken(req);
    const user = authStore.verifySession(token);
    if (user && token) {
      setSessionCookie(req, res, token);
    }
    res.json({
      authenticated: Boolean(user),
      user,
      token: user ? token : null,
      ownerClaimed: authStore.isOwnerClaimed(),
      ownerEnvConfigured: authStore.isOwnerEnvConfigured(),
      onlineCount: presenceWs.getOnlineCount(),
    });
  });

  app.post('/api/auth/register', noStorePrivate, requireCsrf, authRateLimit, authJsonParser, async (req, res) => {
    try {
      const body = (req.body || {}) as { username?: unknown; password?: unknown; avatarUrl?: unknown };
      const result = await authStore.register({
        username: body.username,
        password: body.password,
        avatarUrl: body.avatarUrl,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      setSessionCookie(req, res, result.token);
      res.status(201).json({
        user: result.user,
        token: result.token,
        onlineCount: presenceWs.getOnlineCount(),
      });
    } catch {
      res.status(500).json({ error: 'Could not create account.' });
    }
  });

  app.post('/api/auth/login', noStorePrivate, requireCsrf, authRateLimit, authJsonParser, async (req, res) => {
    try {
      const body = (req.body || {}) as { username?: unknown; password?: unknown };
      const result = await authStore.login({
        username: body.username,
        password: body.password,
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      setSessionCookie(req, res, result.token);
      res.json({
        user: result.user,
        token: result.token,
        onlineCount: presenceWs.getOnlineCount(),
      });
    } catch {
      res.status(500).json({ error: 'Could not sign in.' });
    }
  });

  app.post('/api/auth/logout', noStorePrivate, requireCsrf, (req, res) => {
    const token = extractSessionToken(req);
    if (token) authStore.revokeSession(token);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.patch('/api/auth/profile', noStorePrivate, requireCsrf, requireAuth, authJsonParser, async (req, res) => {
    try {
      const authUser = (req as express.Request & { authUser: AuthUser }).authUser;
      const body = (req.body || {}) as {
        avatarUrl?: unknown;
        currentPassword?: unknown;
        newPassword?: unknown;
      };
      const result = await authStore.updateProfile(authUser.userKey, body);
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ user: result.user });
    } catch {
      res.status(500).json({ error: 'Could not update profile.' });
    }
  });

  // --- Owner-Only Security Panel API (NEVER returns plaintext passwords or hashes) ---
  app.get('/api/owner/users', noStorePrivate, requireOwner, (_req, res) => {
    const onlineKeys = presenceWs.getOnlineUserKeys();
    const users = authStore.listUsersForOwner(onlineKeys);
    res.json({
      users,
      onlineCount: presenceWs.getOnlineCount(),
      ownerEnvConfigured: authStore.isOwnerEnvConfigured(),
    });
  });

  app.post(
    '/api/owner/users/:userKey/reset-password',
    noStorePrivate,
    requireCsrf,
    requireOwner,
    authJsonParser,
    async (req, res) => {
      try {
        const body = (req.body || {}) as { newPassword?: unknown };
        const result = await authStore.resetUserPasswordByOwner(
          String(req.params.userKey || ''),
          body.newPassword
        );
        if (!result.ok) {
          res.status(result.status).json({ error: result.error });
          return;
        }
        res.json({ ok: true, user: result.user });
      } catch {
        res.status(500).json({ error: 'Could not reset password.' });
      }
    }
  );

  app.post(
    '/api/owner/users/:userKey/kick',
    noStorePrivate,
    requireCsrf,
    requireOwner,
    (req, res) => {
      const revoked = authStore.revokeUserSessions(String(req.params.userKey || ''));
      res.json({ ok: true, revokedSessions: revoked });
    }
  );

  app.delete(
    '/api/owner/users/:userKey',
    noStorePrivate,
    requireCsrf,
    requireOwner,
    (req, res) => {
      const result = authStore.deleteUserByOwner(String(req.params.userKey || ''));
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/lethal-ape/owner-ticket',
    noStorePrivate,
    requireCsrf,
    requireOwner,
    (req, res) => {
      const user = (req as express.Request & { authUser?: AuthUser }).authUser;
      const ticket = user ? authStore.issueScopedTicket('lethal-ape-owner', user.userKey) : null;
      if (!ticket) {
        res.status(403).json({ error: 'Owner access required.' });
        return;
      }
      res.json({ ticket });
    }
  );

  app.post(
    '/api/lilla/owner-ticket',
    noStorePrivate,
    requireCsrf,
    requireOwner,
    (req, res) => {
      const user = (req as express.Request & { authUser?: AuthUser }).authUser;
      const ticket = user ? authStore.issueScopedTicket('lilla-owner', user.userKey) : null;
      if (!ticket) {
        res.status(403).json({ error: 'Owner access required.' });
        return;
      }
      res.json({ ticket });
    }
  );

  // Warm/restore catalog files and js-dos v8 engine assets automatically on startup
  void ensureCatalogFiles().catch((err) => {
    console.error('Startup catalog import error:', err);
  });
  void warmDosZoneEngine().catch(() => {
    // Non-fatal: assets still cache lazily on first game launch
  });

  app.get('/data/:file(catalog\\.json|soundboard-seed\\.json)', async (req, res) => {
    const fileName = String(req.params.file || '');
    try {
      let filePath = findDataFile(fileName);
      if (!filePath) {
        await ensureCatalogFiles();
        filePath = findDataFile(fileName);
      }
      if (!filePath) {
        res.status(503).json({ error: 'Catalog is not available yet.' });
        return;
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('CDN-Cache-Control', 'no-store');
      res.sendFile(filePath);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load catalog data';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      devscordOnline: devscordWs.getOnlineCount(),
      onlineCount: presenceWs.getOnlineCount(),
    });
  });

  // ---------------------------------------------------------------------------
  // 1. REAL IMPORTED GAME / APP HTML, JS & ASSET LOADER: /host/:source/*
  //    Supports ALL 24 user-requested site origins!
  // ---------------------------------------------------------------------------
  app.options('/host/:source/*', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.status(204).end();
  });
  app.options('/host/:source', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.status(204).end();
  });

  app.get('/host/:source', (req, res, next) => {
    if (req.path.endsWith('/')) {
      next();
      return;
    }
    const sourceParam = String(req.params.source || '');
    if (!isValidSource(sourceParam)) {
      res.status(400).json({ error: 'Invalid source' });
      return;
    }
    res.redirect(302, `/host/${sourceParam}/`);
  });

  // Support now.gg relative asset/API requests (/<digits>/*, /ncm/*, /oapi/*, and /accounts/*)
  app.all(/^\/(?:[0-9]+|ncm|oapi|accounts)\//, async (req, res) => {
    const isOapi = req.path.startsWith('/oapi/');
    const isAccounts = req.path.startsWith('/accounts/');
    const isApi = isOapi || isAccounts;
    const allowedMethods = isApi ? ['GET', 'HEAD', 'POST', 'PATCH', 'OPTIONS'] : ['GET', 'HEAD', 'OPTIONS'];
    if (!allowedMethods.includes(req.method)) {
      res.status(405).json({ error: 'Method not allowed' });
      return;
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    const target = resolveSafeUpstreamUrl('nowgg', req.originalUrl);
    if (!target || !/^\/(?:[0-9]+|ncm|oapi|accounts)\//.test(target.cleanPath)) {
      res.status(400).json({ error: 'Invalid path' });
      return;
    }
    const connectAbort = new AbortController();
    const connectTimer = setTimeout(() => connectAbort.abort(), 20000);
    try {
      let body: Buffer | undefined;
      if (req.method === 'POST' || req.method === 'PATCH') {
        const chunks: Buffer[] = [];
        let total = 0;
        const MAX_BODY = 512 * 1024;
        for await (const chunk of req) {
          const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += bufChunk.byteLength;
          if (total > MAX_BODY) {
            clearTimeout(connectTimer);
            res.status(413).json({ error: 'Payload too large' });
            return;
          }
          chunks.push(bufChunk);
        }
        body = Buffer.concat(chunks);
      }
      const forwardHeaders: Record<string, string> = {
        'User-Agent': UA,
        Referer: 'https://now.gg/apps/a/19900/b.html',
        Origin: 'https://now.gg',
        Accept: typeof req.headers.accept === 'string' ? req.headers.accept : '*/*',
      };
      const allowlistedHeaders = [
        'content-type',
        'authorization',
        'x-ngg-fe-version',
        'x-ngg-skip-evar-check',
        'x-ngg-playuser-token',
      ];
      for (const h of allowlistedHeaders) {
        const val = req.headers[h];
        if (typeof val === 'string' && val.length > 0 && val.length <= 8192) {
          forwardHeaders[h] = val;
        }
      }
      if (isApi && typeof req.headers.cookie === 'string') {
        const allowedCookies = req.headers.cookie
          .split(';')
          .map((c) => c.trim())
          .filter((c) => /^(?:ng_evar|ng_evar_v2|_NSID)=/.test(c));
        if (allowedCookies.length > 0) {
          forwardHeaders.Cookie = allowedCookies.join('; ');
        }
      }
      const upstream = await fetch(target.url, {
        method: req.method,
        headers: forwardHeaders,
        body: body ? new Uint8Array(body) : undefined,
        redirect: 'manual',
        signal: connectAbort.signal,
      });
      clearTimeout(connectTimer);
      res.status(upstream.status);
      const ct = upstream.headers.get('content-type');
      if (ct) res.setHeader('Content-Type', ct);
      if (isApi) {
        const setCookies = typeof upstream.headers.getSetCookie === 'function' ? upstream.headers.getSetCookie() : [];
        const safeCookies = setCookies
          .map((c) => c.split(';')[0].trim())
          .filter((nv) => /^(?:ng_evar|ng_evar_v2|_NSID)=/.test(nv))
          .map((nv) => `${nv}; Path=/; HttpOnly; SameSite=Lax`);
        if (safeCookies.length > 0) {
          res.setHeader('Set-Cookie', safeCookies);
        }
      } else if (upstream.status === 200) {
        res.setHeader('Cache-Control', 'public, max-age=3600');
      }
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      clearTimeout(connectTimer);
      res.status(502).send('Error proxying now.gg asset');
    }
  });

  // Serve locally archived Lilla (Gilla WebXR Revived) game with strict path-traversal protection,
  // automatic local disk archival for /host/lilla/assets/*, and owner-only mod menu gating
  const lillaPublicDir = path.resolve(__dirname, 'public', 'games', 'lilla');
  const lillaDiskAssetCache = path.resolve(os.tmpdir(), 'lilla-asset-cache');
  const LILLA_MEM_MAX_BYTES = 96 * 1024 * 1024;
  const lillaMemCache = new Map<string, { buf: Buffer; ct: string }>();
  let lillaMemBytes = 0;
  const lillaInFlight = new Map<string, Promise<{ status: number; buf: Buffer; ct: string; contentRange?: string } | null>>();

  const putLillaMem = (key: string, buf: Buffer, ct: string) => {
    if (buf.byteLength === 0 || buf.byteLength > 24 * 1024 * 1024) return;
    const prev = lillaMemCache.get(key);
    if (prev) {
      lillaMemBytes -= prev.buf.byteLength;
      lillaMemCache.delete(key);
    }
    while (lillaMemBytes + buf.byteLength > LILLA_MEM_MAX_BYTES && lillaMemCache.size > 0) {
      const oldestKey = lillaMemCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = lillaMemCache.get(oldestKey);
      lillaMemCache.delete(oldestKey);
      if (oldest) lillaMemBytes -= oldest.buf.byteLength;
    }
    lillaMemCache.set(key, { buf, ct });
    lillaMemBytes += buf.byteLength;
  };

  app.get('/api/save', noStorePrivate, (req, res) => {
    const authed = getAuthedUser(req);
    res.json({ id: authed ? 1 : 0, data: {} });
  });

  app.get(['/host/lilla', '/host/lilla/*'], async (req, res) => {
    let rawRelPath = '';
    try {
      rawRelPath = decodeURIComponent((req.path.slice('/host/lilla'.length) || '/index.html').split('?')[0]);
    } catch {
      res.status(400).send('Invalid asset path');
      return;
    }
    if (rawRelPath.includes('\0') || rawRelPath.includes('..') || rawRelPath.includes('\\')) {
      res.status(400).send('Invalid asset path');
      return;
    }
    const cleanRel = rawRelPath === '/' || rawRelPath === '' ? 'index.html' : rawRelPath.replace(/^\/+/, '');
    if (cleanRel === 'sw.js') {
      res.status(200);
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.send(
        "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>{e.waitUntil((async()=>{try{const ks=await caches.keys();await Promise.all(ks.map(k=>caches.delete(k)));}catch{}try{await self.registration.unregister();}catch{}try{const cs=await self.clients.matchAll();cs.forEach(c=>c.navigate&&c.navigate(c.url));}catch{}})());});"
      );
      return;
    }
    const resolved = path.resolve(lillaPublicDir, cleanRel);
    if (resolved !== lillaPublicDir && !resolved.startsWith(lillaPublicDir + path.sep)) {
      res.status(403).send('Forbidden');
      return;
    }

    const mimeByExt: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.svg': 'image/svg+xml; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.ogg': 'audio/ogg',
      '.mp3': 'audio/mpeg',
      '.wav': 'audio/wav',
      '.glb': 'model/gltf-binary',
      '.gltf': 'model/gltf+json',
      '.obj': 'text/plain; charset=utf-8',
      '.bin': 'application/octet-stream',
      '.col': 'application/octet-stream',
      '.gz': 'application/gzip',
      '.mp4': 'video/mp4',
      '.webmanifest': 'application/manifest+json',
      '.woff2': 'font/woff2',
      '.ico': 'image/x-icon',
      '.wasm': 'application/wasm',
    };

    const cachedTmpPath = path.resolve(lillaDiskAssetCache, cleanRel);
    const localFile =
      fs.existsSync(resolved) && !fs.statSync(resolved).isDirectory()
        ? resolved
        : cachedTmpPath.startsWith(lillaDiskAssetCache + path.sep) &&
          fs.existsSync(cachedTmpPath) &&
          !fs.statSync(cachedTmpPath).isDirectory()
        ? cachedTmpPath
        : null;

    if (localFile) {
      const ext = path.extname(localFile).toLowerCase();
      if (ext === '.html' || ext === '.htm') {
        let html = fs.readFileSync(localFile, 'utf8');
        const lloTicket = typeof req.query._llo === 'string' ? req.query._llo : '';
        const authedOwner = getAuthedUser(req);
        const ticketUserKey = lloTicket ? authStore.verifyScopedTicket('lilla-owner', lloTicket) : null;
        const isLillaOwnerAuthed = Boolean(authedOwner?.isOwner || ticketUserKey);

        if (isLillaOwnerAuthed) {
          const effectiveTicket =
            lloTicket && ticketUserKey
              ? lloTicket
              : authedOwner
              ? authStore.issueScopedTicket('lilla-owner', authedOwner.userKey) || ''
              : '';
          const ownerScript = `<script data-lilla-owner="1">window.__LILLA_OWNER__=${JSON.stringify({
            isOwner: true,
            ticket: effectiveTicket,
          })};</script>`;
          html = html.includes('</head>') ? html.replace('</head>', `${ownerScript}</head>`) : `${ownerScript}${html}`;
        }

        res.status(200);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
        res.setHeader('CDN-Cache-Control', 'no-store');
        res.setHeader('Vary', 'Cookie');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.send(html);
        return;
      }

      res.setHeader('Content-Type', mimeByExt[ext] || 'application/octet-stream');
      res.setHeader('Cache-Control', ext === '.js' || ext === '.svg' ? 'public, max-age=86400' : 'public, max-age=3600');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.sendFile(localFile);
      return;
    }

    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
    if (!rangeHeader) {
      const memHit = lillaMemCache.get(cleanRel);
      if (memHit) {
        res.status(200);
        res.setHeader('Content-Type', memHit.ct);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.send(memHit.buf);
        return;
      }
    }

    // Fetch & archive real Gilla WebXR assets on demand under /host/lilla/assets/*
    if (cleanRel.startsWith('assets/')) {
      const encodedPath = cleanRel
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/');
      const cfUrl = `https://gilla-webxr.pages.dev/${encodedPath}`;
      const wbUrl = `http://web.archive.org/web/20261211025857id_/https://gilla-webxr.pages.dev/${encodedPath}`;

      const fetchUpstream = async (): Promise<{ status: number; buf: Buffer; ct: string; contentRange?: string } | null> => {
        const reqHeaders: Record<string, string> = { 'User-Agent': UA, Accept: '*/*' };
        if (rangeHeader) reqHeaders.Range = rangeHeader;
        const ext = path.extname(cleanRel).toLowerCase();

        // Try live Cloudflare Pages origin up to 3 times with short backoff before falling back to Wayback
        const attempts: Array<{ url: string; timeoutMs: number }> = [
          { url: cfUrl, timeoutMs: 12000 },
          { url: cfUrl, timeoutMs: 12000 },
          { url: cfUrl, timeoutMs: 14000 },
          { url: wbUrl, timeoutMs: 5000 },
        ];

        for (let idx = 0; idx < attempts.length; idx++) {
          const { url, timeoutMs } = attempts[idx];
          try {
            const upstream = await fetch(url, {
              headers: reqHeaders,
              redirect: 'follow',
              signal: AbortSignal.timeout(timeoutMs),
            });
            const rawCt = (upstream.headers.get('content-type') || '').toLowerCase();
            // Cloudflare Pages returns index.html with 200 text/html for missing assets
            if (!upstream.ok || (ext !== '.html' && ext !== '.htm' && rawCt.includes('text/html'))) {
              if ((upstream.status === 404 || rawCt.includes('text/html')) && idx === 0) {
                idx = attempts.length - 2;
              }
              continue;
            }
            const buf = Buffer.from(await upstream.arrayBuffer());
            const ct = mimeByExt[ext] || upstream.headers.get('content-type') || 'application/octet-stream';
            const contentRange = upstream.headers.get('content-range') || undefined;

            if (upstream.status === 200 && !rangeHeader && buf.byteLength > 0 && buf.byteLength <= 25 * 1024 * 1024) {
              putLillaMem(cleanRel, buf, ct);
              if (cachedTmpPath.startsWith(lillaDiskAssetCache + path.sep)) {
                void fs.promises
                  .mkdir(path.dirname(cachedTmpPath), { recursive: true })
                  .then(() => fs.promises.writeFile(cachedTmpPath, buf))
                  .catch(() => {});
              }
            }
            return { status: upstream.status, buf, ct, contentRange };
          } catch {
            if (idx < attempts.length - 1) {
              await new Promise((r) => setTimeout(r, 120 + idx * 80));
            }
          }
        }
        return null;
      };

      let result: { status: number; buf: Buffer; ct: string; contentRange?: string } | null = null;
      if (!rangeHeader) {
        let inflight = lillaInFlight.get(cleanRel);
        if (!inflight) {
          inflight = fetchUpstream().finally(() => {
            lillaInFlight.delete(cleanRel);
          });
          lillaInFlight.set(cleanRel, inflight);
        }
        result = await inflight;
      } else {
        result = await fetchUpstream();
      }

      if (result) {
        res.status(result.status);
        res.setHeader('Content-Type', result.ct);
        if (result.contentRange) res.setHeader('Content-Range', result.contentRange);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.send(result.buf);
        return;
      }

      res.status(502).send('Upstream asset temporarily unavailable');
      return;
    }

    res.status(404).send('Not found');
  });

  app.get('/host/:source/*', async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');

    const sourceParam = String(req.params.source || '');
    const rawRestFull = req.originalUrl.slice(`/host/${sourceParam}`.length) || '/';
    let laoTicket = '';
    let rawRest = rawRestFull;
    const qMarkIdx = rawRestFull.indexOf('?');
    if (qMarkIdx !== -1) {
      const basePath = rawRestFull.slice(0, qMarkIdx);
      const sp = new URLSearchParams(rawRestFull.slice(qMarkIdx + 1));
      laoTicket = sp.get('_lao') || '';
      if (sp.has('_lao')) {
        sp.delete('_lao');
        const cleanedQs = sp.toString();
        rawRest = cleanedQs ? `${basePath}?${cleanedQs}` : basePath;
      }
    }

    const target = resolveSafeUpstreamUrl(sourceParam, rawRest);
    if (!target) {
      res.status(400).json({ error: 'Invalid game source or path' });
      return;
    }

    const reqPathLower = target.cleanPath.split('?')[0].toLowerCase();
    // Noah's Gorilla Tag HTML points to a dead 404 jsDelivr repo; redirect to the working Truffled build
    if (target.source === 'noah' && reqPathLower === '/library/161.html') {
      res.redirect(302, '/host/truffled/games/gtag/index.html');
      return;
    }
    // Capuchin's upstream ServiceWorker tries to cache unsplit 404 files and clones 20MB parts in RAM
    if (target.source === 'truffled' && reqPathLower === '/games/capuchinbog/serviceworker.js') {
      res.status(200);
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        'self.addEventListener("install",()=>self.skipWaiting());self.addEventListener("activate",e=>e.waitUntil(self.registration.unregister()));'
      );
      return;
    }

    const hasRangeHeader = typeof req.headers.range === 'string';
    const isBinaryPath = isImmutableBinaryAssetPath(target.cleanPath);
    const parsedReqRange = hasRangeHeader ? parseByteRange(req.headers.range as string) : null;
    const rangeCacheKey =
      req.method === 'GET' && hasRangeHeader && parsedReqRange
        ? `${target.source}:${target.cleanPath}:${String(req.headers.range).trim().toLowerCase()}`
        : null;
    if (rangeCacheKey) {
      const hit = getCachedRangeChunk(rangeCacheKey);
      if (hit) {
        res.status(hit.status);
        res.setHeader('Content-Type', hit.contentType);
        res.setHeader('Content-Range', hit.contentRange);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Encoding', 'identity');
        res.setHeader('Cache-Control', 'public, max-age=86400, no-transform');
        res.setHeader('X-Accel-Buffering', 'no');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
        res.setHeader('Vary', 'Range');
        res.setHeader('Content-Length', String(hit.buf.byteLength));
        res.end(hit.buf);
        return;
      }
    }
    if (req.method === 'GET' && !hasRangeHeader) {
      if (target.source === 'doszone') {
        const cachedPage = getCachedDosZonePage(target.cleanPath);
        if (cachedPage?.redirect) {
          res.redirect(302, cachedPage.redirect);
          return;
        }
        if (cachedPage?.html) {
          res.status(200);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'public, max-age=300');
          res.send(cachedPage.html);
          return;
        }
      } else if (target.source === 'boxedwine64' && !isImmutableBinaryAssetPath(target.cleanPath.replace(/\.(?:wasm|js|css|json|zip)$/i, '.skip')) && /^\/Boxedwine64\/(?:boxedwine\.css|wine64-launcher\.js|boxedwine64\.js|boxedwine64\.wasm|glibc-rootfs64\.zip|prefix64\.zip|wine(?:32|64)\.zip\.manifest\.json)$/i.test(target.cleanPath.split('?')[0])) {
        const bwKey = `bw64:${target.cleanPath.split('?')[0]}`;
        const cachedBw = getCachedEngineAsset(bwKey);
        if (cachedBw) {
          res.status(200);
          res.setHeader('Content-Type', cachedBw.contentType);
          res.setHeader('Content-Length', String(cachedBw.buf.byteLength));
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Content-Encoding', 'identity');
          res.setHeader('Cache-Control', 'public, max-age=604800, immutable, no-transform');
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
          for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
            res.setHeader(k, v);
          }
          res.send(cachedBw.buf);
          return;
        }
      } else if (target.source === 'doszone-br' && /^\/js-dos\//i.test(target.cleanPath)) {
        const cachedEngine = getCachedEngineAsset(target.cleanPath);
        if (cachedEngine) {
          res.status(200);
          res.setHeader('Content-Type', cachedEngine.contentType);
          res.setHeader('Content-Length', String(cachedEngine.buf.byteLength));
          res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
          res.send(cachedEngine.buf);
          return;
        }
      } else if (
        (target.source === 'doszone-cdn' || target.source === 'doszone-br' || target.source === 'doszone-uploads') &&
        target.cleanPath.toLowerCase().includes('.jsdos')
      ) {
        const bundleKey = `${target.source}:${target.cleanPath}`;
        const cachedBundle = getCachedBundleAsset(bundleKey);
        if (cachedBundle) {
          res.status(200);
          res.setHeader('Content-Type', cachedBundle.contentType);
          res.setHeader('Content-Length', String(cachedBundle.buf.byteLength));
          res.setHeader('Accept-Ranges', 'bytes');
          res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
          res.send(cachedBundle.buf);
          return;
        }
      }
    }

    const connectAbort = new AbortController();
    const connectTimer = setTimeout(() => connectAbort.abort(), 20000);
    try {
      let upstream: Response;
      if (target.source === 'playtab' && req.method === 'GET') {
        let currentUrl = target.url;
        let manualRes: Response | null = null;
        for (let hop = 0; hop < 4; hop++) {
          manualRes = await fetch(currentUrl, {
            method: 'GET',
            headers: upstreamHeaders('playtab', req.headers),
            redirect: 'manual',
            signal: connectAbort.signal,
          });
          if (manualRes.status >= 300 && manualRes.status < 400) {
            const loc = manualRes.headers.get('location');
            if (!loc) break;
            const resolved = new URL(loc, currentUrl);
            const withLao = (pathUrl: string): string => {
              if (!laoTicket) return pathUrl;
              return `${pathUrl}${pathUrl.includes('?') ? '&' : '?'}_lao=${encodeURIComponent(laoTicket)}`;
            };
            if (resolved.origin === 'https://play.playtab.fun') {
              clearTimeout(connectTimer);
              res.redirect(302, withLao(`/host/playtab-play${resolved.pathname}${resolved.search}`));
              return;
            }
            if (resolved.origin === 'https://ps2.playtab.fun') {
              clearTimeout(connectTimer);
              res.redirect(302, `/host/playtab-ps2${resolved.pathname}${resolved.search}`);
              return;
            }
            if (resolved.origin === 'https://v2.fiveplay.lol') {
              clearTimeout(connectTimer);
              res.redirect(302, `/host/fiveplay-gta5${resolved.pathname}${resolved.search}`);
              return;
            }
            if (resolved.origin === 'https://playgta5.com') {
              clearTimeout(connectTimer);
              res.redirect(302, `/host/playgta5${resolved.pathname}${resolved.search}`);
              return;
            }
            if (resolved.origin === 'https://gta.rabisco.net') {
              clearTimeout(connectTimer);
              res.redirect(302, `/host/rabisco-gtavc${resolved.pathname}${resolved.search}`);
              return;
            }
            if (resolved.origin === 'https://bigpicture.playtab.fun') {
              currentUrl = resolved.toString();
              continue;
            }
            if (resolved.protocol === 'https:') {
              clearTimeout(connectTimer);
              const safeExt = resolved.toString().replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
              res.status(200);
              res.setHeader('Content-Type', 'text/html; charset=utf-8');
              res.setHeader('Cache-Control', 'public, max-age=300');
              res.send(
                `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PlayTab Game</title><style>html,body{margin:0;padding:0;width:100%;height:100%;background:#090b10;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;overflow:hidden}.bar{height:38px;padding:0 12px;background:#0d111a;border-bottom:1px solid rgba(255,255,255,0.08);display:flex;align-items:center;justify-content:space-between;font-size:12px}.btn{background:#4f46e5;color:#fff;text-decoration:none;padding:5px 10px;border-radius:6px;font-weight:600;font-size:11px}iframe{width:100%;height:calc(100% - 38px);border:0;display:block;background:#000}iframe[src*="ads"],iframe[src*="adsystem"],div[class*="ad-"]{display:none!important}</style><script>try{window.open=function(){return null;};}catch(e){}</script></head><body><div class="bar"><span>Hosted externally by PlayTab partner</span><a class="btn" href="${safeExt}" target="_blank" rel="noopener noreferrer">Open in New Tab</a></div><iframe src="${safeExt}" allow="fullscreen; autoplay; gamepad; clipboard-read; clipboard-write" referrerpolicy="strict-origin-when-cross-origin"></iframe></body></html>`
              );
              return;
            }
          }
          break;
        }
        upstream = manualRes!;
      } else {
        const reqHdrs = upstreamHeaders(target.source, req.headers);
        if (isBinaryPath) reqHdrs['Accept-Encoding'] = 'identity';
        upstream = await fetch(target.url, {
          method: req.method === 'HEAD' ? 'HEAD' : 'GET',
          headers: reqHdrs,
          redirect: 'follow',
          signal: connectAbort.signal,
        });
      }
      clearTimeout(connectTimer);

      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status).send(`Upstream returned HTTP ${upstream.status}`);
        return;
      }

      if (req.method === 'HEAD') {
        res.status(upstream.status);
        const ct = resolveBinaryContentType(
          target.source,
          target.cleanPath,
          upstream.headers.get('content-type') || '',
          upstream.headers.get('content-encoding')
        );
        const ce = upstream.headers.get('content-encoding');
        const cl = upstream.headers.get('content-length');
        const ar = upstream.headers.get('accept-ranges');
        const cr = upstream.headers.get('content-range');
        const dl = upstream.headers.get('x-download-url');
        res.setHeader('Content-Type', ct);
        if (isBinaryPath || hasRangeHeader) {
          res.setHeader('Cache-Control', 'public, max-age=86400, no-transform');
          res.setHeader('Content-Encoding', 'identity');
          res.setHeader('X-Accel-Buffering', 'no');
          res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
          res.setHeader('Accept-Ranges', ar || 'bytes');
        } else if (ar) {
          res.setHeader('Accept-Ranges', ar);
        }
        if (cl && !ce) res.setHeader('Content-Length', cl);
        if (cr) res.setHeader('Content-Range', cr);
        if (dl) res.setHeader('X-Download-URL', dl);
        res.end();
        return;
      }

      const rawContentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const isHtml =
        rawContentType.toLowerCase().includes('text/html') ||
        target.cleanPath.endsWith('.html') ||
        target.cleanPath.endsWith('/');

      if (isHtml) {
        let html = await upstream.text();

        // Automatically unwrap Basket/Kiwi ad/navbar shell to the raw /storage/*.html game
        if (target.source === 'basket' && !target.cleanPath.startsWith('/storage/')) {
          const inner = extractBasketInnerSrc(html);
          if (inner) {
            res.redirect(302, `/host/basket${inner}`);
            return;
          }
        }

        // Automatically unwrap PlayTab /play/<slug>?bp=1 wrapper pages directly to proxied runners
        if (target.source === 'playtab') {
          const inner = extractPlayTabInnerSrc(html);
          if (inner) {
            if (!inner.externalUrl) {
              const nextLoc = laoTicket
                ? `${inner.hostUrl}${inner.hostUrl.includes('?') ? '&' : '?'}_lao=${encodeURIComponent(laoTicket)}`
                : inner.hostUrl;
              res.redirect(302, nextLoc);
              return;
            }
          }
        }

        // Unwrap crafted HTML games, multiplayer lobbies, and DMCA alternate links on DOS Zone
        if (target.source === 'doszone') {
          const specialRedirect = extractDosZoneSpecialRedirect(html);
          if (specialRedirect) {
            setCachedDosZonePage(target.cleanPath, { redirect: specialRedirect });
            res.redirect(302, specialRedirect);
            return;
          }
        }

        const isBrokenUpstream =
          html.length < 600 &&
          /(?:Couldn['’]t find the requested file|Package size exceeded|User .* is blocked|<title>\s*404\b)/i.test(
            html
          );

        if (isBrokenUpstream) {
          res.status(200);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.send(
            `<!doctype html><html><body style="margin:0;background:#090b10;color:#cbd5e1;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;"><script>try{window.parent.postMessage({type:"studymath:source-unavailable"},window.location.origin);}catch(e){}</script><p style="font-size:14px;">Switching to alternate imported source...</p></body></html>`
          );
          return;
        }

        const isIsolatedWasmTool = isIsolatedHostSource(target.source, target.cleanPath);

        // Optimize Capuchin WebGL loader: disable broken SW, fetch parts in parallel, avoid 360MB RAM copy, show MB progress
        if (target.source === 'truffled' && reqPathLower === '/games/capuchinbog/index.html') {
          html = html
            .replace(
              'if("serviceWorker"in navigator)navigator.serviceWorker.register("ServiceWorker.js");',
              'if("serviceWorker"in navigator){navigator.serviceWorker.getRegistrations().then(rs=>rs.forEach(r=>{if(r.scope.includes("CapuchinBog"))r.unregister();})).catch(()=>{});}'
            )
            .replace(
              'function sp(r){fl.style.width=Math.min(Math.round(r*100),100)+"%"}',
              'const pt=document.createElement("div");pt.style.cssText="position:relative;z-index:1;color:#e2e8f0;font-size:13px;font-weight:700;text-shadow:0 1px 4px #000";document.getElementById("ls").appendChild(pt);function sp(r,msg){const pct=Math.min(Math.round(r*100),100);fl.style.width=pct+"%";pt.textContent=msg||(pct>=90?"Starting Capuchin... "+pct+"%":"Loading Capuchin... "+pct+"%")}'
            )
            .replace(
              'async function sf(name,cnt,up){const sz=await Promise.all(Array.from({length:cnt},(_,i)=>fetch(B+"/"+name+".part"+(i+1),{method:"HEAD"}).then(r=>r.ok?+r.headers.get("Content-Length")||0:0).catch(()=>0)));const tot=sz.reduce((a,b)=>a+b,0),bu=[];let ld=0;for(let i=1;i<=cnt;i++){const d=await gf(B+"/"+name+".part"+i,l=>up(name,ld+l,tot||1));ld+=d.length;up(name,ld,tot||1);bu.push(d)}const o=new Uint8Array(ld);let f=0;for(const b of bu){o.set(b,f);f+=b.length}return o}',
              'async function sf(name,cnt,up){const sz=await Promise.all(Array.from({length:cnt},(_,i)=>fetch(B+"/"+name+".part"+(i+1),{method:"HEAD"}).then(r=>r.ok?+r.headers.get("Content-Length")||0:0).catch(()=>0)));const tot=sz.reduce((a,b)=>a+b,0),bu=new Array(cnt),pg=new Array(cnt).fill(0);let nx=0;const sum=()=>pg.reduce((a,b)=>a+b,0);const worker=async()=>{while(nx<cnt){const i=nx++;const d=await gf(B+"/"+name+".part"+(i+1),l=>{pg[i]=l;up(name,sum(),tot||1)});pg[i]=d.length;bu[i]=d;up(name,sum(),tot||1)}};await Promise.all(Array.from({length:Math.min(4,cnt)},worker));return bu}'
            )
            .replace(
              'const bl=(d,m)=>URL.createObjectURL(new Blob([d],{type:m}));',
              'const bl=(d,m)=>URL.createObjectURL(new Blob(Array.isArray(d)?d:[d],{type:m}));'
            )
            .replace(
              'sp(sT>0?sL/sT*.85:0)',
              'const _r=sT>0?sL/sT*.85:0;sp(_r,"Loading Capuchin... "+(sL/1048576).toFixed(1)+" / "+(sT/1048576).toFixed(1)+" MB ("+Math.round(_r*100)+"%)")'
            );
        }

        const isLethalApePage = isLethalApeGame(target.source, target.cleanPath, html);
        const isLethalApeOwnerAuthed = Boolean(
          isLethalApePage &&
            (getAuthedUser(req)?.isOwner ||
              (laoTicket && authStore.verifyScopedTicket('lethal-ape-owner', laoTicket)))
        );

        let rewritten = rewriteGameHtml(html, target.source, {
          enableLethalApeOwner: isLethalApeOwnerAuthed,
        });
        if (isLethalApeOwnerAuthed) {
          const isPlayTabWrapper =
            (target.source === 'playtab-play' || target.source === 'playtab') &&
            /bigpicture/i.test(target.cleanPath);
          rewritten = injectLethalApeOwnerPanel(rewritten, isPlayTabWrapper);
        }
        if (target.source === 'doszone') {
          setCachedDosZonePage(target.cleanPath, { html: rewritten });
        }
        res.status(200);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        if (isLethalApePage) {
          res.setHeader('Cache-Control', 'private, no-store');
          res.setHeader('Vary', 'Cookie');
        } else {
          res.setHeader('Cache-Control', 'public, max-age=300');
        }
        if (isIsolatedWasmTool) {
          for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
            res.setHeader(k, v);
          }
        }
        res.send(rewritten);
        return;
      }

      // Binary / JS / CSS / WASM / .swf / .data / .pck / .jsdos / media passthrough
      const isIsolatedWasmAsset = isIsolatedHostSource(target.source, target.cleanPath);
      const upstreamEncoding = upstream.headers.get('content-encoding');
      const resolvedCt = resolveBinaryContentType(
        target.source,
        target.cleanPath,
        rawContentType,
        upstreamEncoding
      );
      const rawLength = Number(upstream.headers.get('content-length') || '0');
      const isEngineAsset =
        ((target.source === 'doszone-br' && /^\/js-dos\//i.test(target.cleanPath)) ||
          (target.source === 'boxedwine64' &&
            /^\/Boxedwine64\/(?:boxedwine\.css|wine64-launcher\.js|boxedwine64\.js|boxedwine64\.wasm|glibc-rootfs64\.zip|prefix64\.zip|wine(?:32|64)\.zip\.manifest\.json)$/i.test(
              target.cleanPath.split('?')[0]
            ))) &&
        upstream.status === 200 &&
        !hasRangeHeader;
      const engineCacheKey =
        target.source === 'boxedwine64' ? `bw64:${target.cleanPath.split('?')[0]}` : target.cleanPath;
      const isCacheableBundle =
        (target.source === 'doszone-cdn' || target.source === 'doszone-br' || target.source === 'doszone-uploads') &&
        target.cleanPath.toLowerCase().includes('.jsdos') &&
        upstream.status === 200 &&
        !hasRangeHeader &&
        rawLength > 0 &&
        rawLength <= DOSZONE_BUNDLE_MAX_ITEM_BYTES;
      const isPatchedPlayTabJs =
        target.source === 'playtab-ps2' &&
        upstream.status === 200 &&
        !hasRangeHeader &&
        resolvedCt.includes('javascript');

      res.status(upstream.status);
      res.setHeader('Content-Type', resolvedCt);
      res.setHeader(
        'Cache-Control',
        isBinaryPath || hasRangeHeader
          ? 'public, max-age=86400, no-transform'
          : target.source.startsWith('doszone-')
            ? 'public, max-age=86400'
            : 'public, max-age=3600'
      );
      if (isBinaryPath || hasRangeHeader) {
        res.setHeader('Content-Encoding', 'identity');
        res.setHeader('X-Accel-Buffering', 'no');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
        res.setHeader('Vary', 'Range');
      }
      if (isIsolatedWasmAsset || target.source === 'playtab-play') {
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      }
      if (isIsolatedWasmAsset) {
        for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
          res.setHeader(k, v);
        }
      }
      const contentRange = upstream.headers.get('content-range');
      if (contentRange) res.setHeader('Content-Range', contentRange);
      const acceptRanges = upstream.headers.get('accept-ranges');
      if (acceptRanges || isBinaryPath || hasRangeHeader) {
        res.setHeader('Accept-Ranges', acceptRanges || 'bytes');
      }
      const downloadUrl = upstream.headers.get('x-download-url');
      if (downloadUrl) res.setHeader('X-Download-URL', downloadUrl);

      // Guaranteed exact-length delivery for byte-range requests (fixes short reads/truncations behind CDNs & reverse proxies)
      if (hasRangeHeader && req.method === 'GET' && parsedReqRange) {
        const expectedLen = expectedRangeLength(parsedReqRange, contentRange);
        const canBufferRange = expectedLen !== null && expectedLen > 0 && expectedLen <= 4 * 1024 * 1024;
        if (canBufferRange) {
          let buf = Buffer.from(await upstream.arrayBuffer());
          let finalStatus = upstream.status;
          let finalContentRange = contentRange || '';

          // Handle upstream ignoring Range and sending 200 full body
          if (upstream.status === 200 && parsedReqRange.end !== null && buf.byteLength > parsedReqRange.start) {
            const sliceEnd = Math.min(buf.byteLength, parsedReqRange.end + 1);
            const totalLen = buf.byteLength;
            buf = buf.subarray(parsedReqRange.start, sliceEnd);
            finalStatus = 206;
            finalContentRange = `bytes ${parsedReqRange.start}-${sliceEnd - 1}/${totalLen}`;
          }

          // Retry up to 2 times if the upstream stream returned fewer bytes than promised
          for (let attempt = 1; attempt <= 2 && buf.byteLength !== expectedLen; attempt++) {
            const retryHdrs = upstreamHeaders(target.source, req.headers);
            retryHdrs['Accept-Encoding'] = 'identity';
            const retryRes = await fetch(target.url, {
              method: 'GET',
              headers: retryHdrs,
              redirect: 'follow',
              signal: AbortSignal.timeout(20000),
            });
            if (!retryRes.ok && retryRes.status !== 206) continue;
            let retryBuf = Buffer.from(await retryRes.arrayBuffer());
            const retryCr = retryRes.headers.get('content-range') || '';
            if (retryRes.status === 200 && parsedReqRange.end !== null && retryBuf.byteLength > parsedReqRange.start) {
              const sliceEnd = Math.min(retryBuf.byteLength, parsedReqRange.end + 1);
              const totalLen = retryBuf.byteLength;
              retryBuf = retryBuf.subarray(parsedReqRange.start, sliceEnd);
              finalStatus = 206;
              finalContentRange = `bytes ${parsedReqRange.start}-${sliceEnd - 1}/${totalLen}`;
            } else {
              finalStatus = retryRes.status;
              if (retryCr) finalContentRange = retryCr;
            }
            if (retryBuf.byteLength === expectedLen || retryBuf.byteLength > buf.byteLength) {
              buf = retryBuf;
            }
          }

          if (buf.byteLength !== expectedLen) {
            res.status(502).end();
            return;
          }
          if (rangeCacheKey && finalContentRange) {
            setCachedRangeChunk(rangeCacheKey, {
              buf,
              contentType: resolvedCt,
              contentRange: finalContentRange,
              status: finalStatus,
            });
          }
          res.status(finalStatus);
          if (finalContentRange) res.setHeader('Content-Range', finalContentRange);
          res.setHeader('Content-Length', String(buf.byteLength));
          res.end(buf);
          return;
        }
      }

      if (isPatchedPlayTabJs) {
        const jsText = patchPlayTabPs2Js(await upstream.text());
        const jsBuf = Buffer.from(jsText, 'utf8');
        res.setHeader('Content-Length', String(jsBuf.byteLength));
        res.send(jsBuf);
        return;
      }

      if (isEngineAsset || isCacheableBundle) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (isEngineAsset) {
          setCachedEngineAsset(engineCacheKey, buf, resolvedCt);
        } else {
          setCachedBundleAsset(`${target.source}:${target.cleanPath}`, buf, resolvedCt);
        }
        res.setHeader('Content-Length', String(buf.byteLength));
        res.send(buf);
        return;
      }

      // Only pass upstream Content-Length when upstream was NOT compressed (fetch auto-decompresses br/gzip)
      if (rawLength > 0 && !upstreamEncoding) {
        res.setHeader('Content-Length', String(rawLength));
      }

      if (upstream.body) {
        const nodeStream = Readable.fromWeb(upstream.body as unknown as WebReadableStream<Uint8Array>);
        nodeStream.on('error', () => {
          if (!res.headersSent) res.status(502);
          res.end();
        });
        nodeStream.pipe(res);
        return;
      }

      const arrayBuf = await upstream.arrayBuffer();
      res.setHeader('Content-Length', String(arrayBuf.byteLength));
      res.send(Buffer.from(arrayBuf));
    } catch (err) {
      clearTimeout(connectTimer);
      const msg = err instanceof Error ? err.message : 'Failed to load game asset';
      if (!res.headersSent) {
        const pathOnly = (target.cleanPath.split('?')[0] || '/').toLowerCase();
        const isDocReq = pathOnly === '/' || pathOnly.endsWith('.html') || pathOnly.endsWith('.htm') || pathOnly.endsWith('/');
        if (isDocReq) {
          const safeHost = target.origin.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const safeMsg = msg.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          res.status(502);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.send(
            `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Source Temporarily Unreachable</title></head><body style="margin:0;background:#07090f;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:24px;box-sizing:border-box;"><div style="max-width:440px;width:100%;background:#111520;border:1px solid rgba(255,255,255,0.09);border-radius:16px;padding:24px;text-align:center;"><h1 style="margin:0 0 8px;font-size:18px;font-weight:700;color:#fff;">Upstream host unreachable</h1><p style="margin:0 0 18px;font-size:13px;line-height:1.5;color:#94a3b8;">Could not load live game files from <strong style="color:#cbd5e1;">${safeHost}</strong> (${safeMsg}). Try again once the host responds.</p><button type="button" onclick="location.reload()" style="background:#4f46e5;color:#fff;border:0;border-radius:10px;padding:9px 18px;font-size:13px;font-weight:600;cursor:pointer;">Retry</button></div></body></html>`
          );
          return;
        }
        res.status(502).send(`Game loader error: ${msg}`);
      } else {
        res.end();
      }
    }
  });

  // ---------------------------------------------------------------------------
  // 2. GAME COVER THUMBNAILS: /api/thumb/playtab-ext & /api/thumb/:source/*
  // ---------------------------------------------------------------------------
  // Bunny.net Pull Zones ignore query strings by default; helper prevents shared CDN collisions
  // on legacy ?u= / ?url= endpoints and dynamic query-string JSON APIs.
  const setNoCdnCacheHeaders = (res: express.Response) => {
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('CDN-Cache-Control', 'no-store');
    res.setHeader('Surrogate-Control', 'no-store');
  };

  const handlePlayTabThumb = async (rawUrl: string, isPathKeyed: boolean, res: express.Response) => {
    if (!isAllowedPlayTabThumbUrl(rawUrl)) {
      res.status(400).end();
      return;
    }

    const cacheKey = `ptthumb:${rawUrl}`;
    const setCacheHeader = () => {
      if (isPathKeyed) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      } else {
        setNoCdnCacheHeaders(res);
      }
    };

    const cached = getCachedImage(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      setCacheHeader();
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.send(cached.buf);
      return;
    }

    try {
      const parsed = new URL(rawUrl);
      const reqHeaders: Record<string, string> = {
        'User-Agent': UA,
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      };
      if (parsed.hostname.endsWith('.playtab.fun')) {
        reqHeaders.Referer = 'https://bigpicture.playtab.fun/';
      }
      const upstream = await fetch(rawUrl, {
        headers: reqHeaders,
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const contentType = upstream.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
        res.status(415).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      setCachedImage(cacheKey, buf, contentType);
      res.setHeader('Content-Type', contentType);
      setCacheHeader();
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  };

  app.get('/api/thumb/playtab-ext/p/*', async (req, res) => {
    const encoded = req.originalUrl.slice('/api/thumb/playtab-ext/p/'.length);
    const decoded = decodeProxyTargetPath(encoded);
    if (!decoded) {
      res.status(400).end();
      return;
    }
    await handlePlayTabThumb(decoded, true, res);
  });

  app.get('/api/thumb/playtab-ext', async (req, res) => {
    const rawUrl = String(req.query.u || '').trim();
    await handlePlayTabThumb(rawUrl, false, res);
  });

  app.get('/api/thumb/:source/*', async (req, res) => {
    const sourceParam = String(req.params.source || '');
    const rawRest = req.originalUrl.slice(`/api/thumb/${sourceParam}`.length) || '/';

    const target = resolveSafeUpstreamUrl(sourceParam, rawRest);
    if (!target) {
      res.status(400).end();
      return;
    }

    const cacheKey = `${target.source}:${target.cleanPath}`;
    const cached = getCachedImage(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.send(cached.buf);
      return;
    }

    try {
      const upstream = await fetch(target.url, {
        headers: upstreamHeaders(target.source),
        redirect: 'follow',
        signal: AbortSignal.timeout(10000),
      });

      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'image/png';
      if (!contentType.startsWith('image/') && !contentType.includes('octet-stream')) {
        res.status(415).end();
        return;
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      setCachedImage(cacheKey, buf, contentType);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  // ---------------------------------------------------------------------------
  // 3. SOUNDBOARD: online-soundboard.com + community uploads
  // ---------------------------------------------------------------------------
  const soundboardUploadParser = express.json({ limit: '24mb' });

  app.get('/api/soundboard/custom', noStorePrivate, (req, res) => {
    const category = String(req.query.category || '').trim().toLowerCase();
    const q = String(req.query.q || '').trim().slice(0, 100);
    res.json({
      sounds: soundboardStore.list({ category, query: q }),
    });
  });

  app.post(
    '/api/soundboard/custom',
    noStorePrivate,
    requireCsrf,
    requireAuth,
    soundboardUploadParser,
    (req, res) => {
      try {
        const authUser = (req as express.Request & { authUser: AuthUser }).authUser;
        const body = (req.body || {}) as {
          title?: unknown;
          category?: unknown;
          audioDataUrl?: unknown;
          imageDataUrl?: unknown;
        };
        const result = soundboardStore.create({
          title: body.title,
          category: body.category,
          audioDataUrl: body.audioDataUrl,
          imageDataUrl: body.imageDataUrl,
          username: authUser.username,
          userKey: authUser.userKey,
        });
        if (!result.ok) {
          res.status(result.status).json({ error: result.error });
          return;
        }
        soundboardWs.broadcastCustomAdded(result.sound);
        res.status(201).json({ sound: result.sound });
      } catch {
        res.status(500).json({ error: 'Failed to save uploaded sound.' });
      }
    }
  );

  app.post('/api/soundboard/custom/:id/tap', noStorePrivate, requireCsrf, (req, res) => {
    const id = String(req.params.id || '');
    if (!/^c_[a-zA-Z0-9_-]{8,40}$/.test(id)) {
      res.status(400).json({ error: 'Invalid sound ID' });
      return;
    }
    const taps = soundboardStore.recordTap(id);
    if (taps === null) {
      res.status(404).json({ error: 'Sound not found' });
      return;
    }
    soundboardWs.broadcastCustomTap(id, taps);
    res.json({ taps });
  });

  app.delete('/api/soundboard/custom/:id', noStorePrivate, requireCsrf, requireAuth, (req, res) => {
    const id = String(req.params.id || '');
    if (!/^c_[a-zA-Z0-9_-]{8,40}$/.test(id)) {
      res.status(400).json({ error: 'Invalid sound ID' });
      return;
    }
    const authUser = (req as express.Request & { authUser: AuthUser }).authUser;
    const result = soundboardStore.delete(id, authUser.userKey, authUser.isOwner);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    soundboardWs.broadcastCustomDeleted(id);
    res.json({ ok: true });
  });

  app.get('/api/soundboard/custom/:id/audio', (req, res) => {
    const id = String(req.params.id || '');
    if (!/^c_[a-zA-Z0-9_-]{8,40}$/.test(id)) {
      res.status(400).end();
      return;
    }
    const entry = soundboardStore.getAudioFile(id);
    if (!entry) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', entry.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(entry.path);
  });

  app.get('/api/soundboard/custom/:id/preview', (req, res) => {
    const id = String(req.params.id || '');
    if (!/^c_[a-zA-Z0-9_-]{8,40}$/.test(id)) {
      res.status(400).end();
      return;
    }
    const entry = soundboardStore.getPreviewFile(id);
    if (!entry) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', entry.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(entry.path);
  });

  app.get('/api/soundboard/feed', async (req, res) => {
    const filter = String(req.query.filter || 'all_time') as SoundboardFilter;
    const category = String(req.query.category || '').toLowerCase();
    const cursor = decodeSoundboardCursor(req.query.cursor);

    if (!ALLOWED_SB_FILTERS.has(filter) || !ALLOWED_SB_CATEGORIES.has(category)) {
      res.status(400).json({ error: 'Invalid soundboard filter or category' });
      return;
    }

    try {
      const { params, feedSeed, feedTimestamp } = buildUpstreamActionParams({
        action: 'get-video-data',
        filter,
        category: category || undefined,
        cursor,
      });

      const upstream = await fetch('https://online-soundboard.com/api/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': UA,
        },
        body: params.toString(),
        signal: AbortSignal.timeout(12000),
      });

      if (!upstream.ok) {
        res.status(502).json({ error: `Soundboard upstream HTTP ${upstream.status}` });
        return;
      }

      const rawText = await upstream.text();
      const data = JSON.parse(rawText) as {
        has_more?: boolean;
        result?: unknown[];
        next_pool_cursor?: { hot?: unknown; id?: unknown };
      };
      const sounds = normalizeSoundboardResult(data.result);
      const { nextCursor, hasMore } = extractNextCursor({
        rawText,
        parsed: data,
        filter,
        feedSeed,
        feedTimestamp,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        hasMore,
        nextCursor,
        sounds,
      });
    } catch {
      res.status(502).json({ error: 'Could not reach online-soundboard.com' });
    }
  });

  app.get('/api/soundboard/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);
    const filter = String(req.query.filter || 'all_time') as SoundboardFilter;
    const cursor = decodeSoundboardCursor(req.query.cursor);

    if (!q) {
      res.json({ hasMore: false, nextCursor: null, sounds: [] });
      return;
    }
    if (!ALLOWED_SB_FILTERS.has(filter)) {
      res.status(400).json({ error: 'Invalid filter' });
      return;
    }

    try {
      const { params, feedSeed, feedTimestamp } = buildUpstreamActionParams({
        action: 'search-video-data',
        filter,
        searchText: q,
        cursor,
      });

      const upstream = await fetch('https://online-soundboard.com/api/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'User-Agent': UA,
        },
        body: params.toString(),
        signal: AbortSignal.timeout(12000),
      });

      if (!upstream.ok) {
        res.status(502).json({ error: `Soundboard search HTTP ${upstream.status}` });
        return;
      }

      const rawText = await upstream.text();
      const data = JSON.parse(rawText) as {
        has_more?: boolean;
        result?: unknown[];
        next_pool_cursor?: { hot?: unknown; id?: unknown };
      };
      const sounds = normalizeSoundboardResult(data.result);
      const { nextCursor, hasMore } = extractNextCursor({
        rawText,
        parsed: data,
        filter,
        feedSeed,
        feedTimestamp,
      });

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        hasMore,
        nextCursor,
        sounds,
      });
    } catch {
      res.status(502).json({ error: 'Soundboard search failed' });
    }
  });

  app.get('/api/soundboard/preview/*', async (req, res) => {
    const rawRel = req.originalUrl.slice('/api/soundboard/preview/'.length);
    if (!rawRel || rawRel.includes('..') || rawRel.includes('\\') || rawRel.startsWith('/')) {
      res.status(400).end();
      return;
    }
    const targetUrl = `https://online-soundboard.com/api/preview/${rawRel}`;
    if (!isAllowedSoundboardMediaUrl(targetUrl)) {
      res.status(400).end();
      return;
    }

    const cacheKey = `sbprev:${rawRel}`;
    const cached = getCachedImage(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(cached.buf);
      return;
    }

    try {
      const upstream = await fetch(targetUrl, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(10000),
      });
      if (!upstream.ok) {
        res.status(upstream.status).end();
        return;
      }
      const ct = upstream.headers.get('content-type') || 'image/jpeg';
      if (!ct.startsWith('image/')) {
        res.status(415).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      setCachedImage(cacheKey, buf, ct);
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  const execFileAsync = promisify(execFile);
  const MAX_SB_AUDIO_CACHE_ENTRIES = 120;
  const MAX_SB_AUDIO_CACHE_BYTES = 48 * 1024 * 1024;
  const SB_AUDIO_CACHE_TTL_MS = 10 * 60 * 1000;
  const sbAudioCache = new Map<string, { buf: Buffer; contentType: string; expiresAt: number }>();
  const sbAudioInflight = new Map<string, Promise<{ buf: Buffer; contentType: string }>>();
  let sbAudioCacheBytes = 0;

  const getCachedSoundboardAudio = (id: string) => {
    const entry = sbAudioCache.get(id);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      sbAudioCache.delete(id);
      sbAudioCacheBytes -= entry.buf.byteLength;
      return null;
    }
    // Refresh LRU order
    sbAudioCache.delete(id);
    sbAudioCache.set(id, entry);
    return entry;
  };

  const setCachedSoundboardAudio = (id: string, buf: Buffer, contentType: string) => {
    if (buf.byteLength > 8 * 1024 * 1024) return;
    const prev = sbAudioCache.get(id);
    if (prev) {
      sbAudioCache.delete(id);
      sbAudioCacheBytes -= prev.buf.byteLength;
    }
    while (
      (sbAudioCache.size >= MAX_SB_AUDIO_CACHE_ENTRIES ||
        sbAudioCacheBytes + buf.byteLength > MAX_SB_AUDIO_CACHE_BYTES) &&
      sbAudioCache.size > 0
    ) {
      const oldestKey = sbAudioCache.keys().next().value;
      if (!oldestKey) break;
      const oldest = sbAudioCache.get(oldestKey);
      sbAudioCache.delete(oldestKey);
      if (oldest) sbAudioCacheBytes -= oldest.buf.byteLength;
    }
    sbAudioCache.set(id, {
      buf,
      contentType,
      expiresAt: Date.now() + SB_AUDIO_CACHE_TTL_MS,
    });
    sbAudioCacheBytes += buf.byteLength;
  };

  const remuxMp4AudioFaststart = async (inputBuf: Buffer): Promise<Buffer> => {
    const token = crypto.randomBytes(8).toString('hex');
    const inPath = path.join(os.tmpdir(), `sb_in_${token}.mp4`);
    const outPath = path.join(os.tmpdir(), `sb_out_${token}.m4a`);
    try {
      await fs.promises.writeFile(inPath, inputBuf);
      await execFileAsync(
        'ffmpeg',
        ['-y', '-v', 'error', '-i', inPath, '-vn', '-c:a', 'copy', '-movflags', '+faststart', '-f', 'mp4', outPath],
        { timeout: 6000 }
      );
      const outBuf = await fs.promises.readFile(outPath);
      if (outBuf.length >= 64) {
        return outBuf;
      }
      return inputBuf;
    } catch {
      return inputBuf;
    } finally {
      await fs.promises.unlink(inPath).catch(() => {});
      await fs.promises.unlink(outPath).catch(() => {});
    }
  };

  const loadNormalizedSoundboardAudio = async (
    id: string
  ): Promise<{ buf: Buffer; contentType: string }> => {
    const cached = getCachedSoundboardAudio(id);
    if (cached) return { buf: cached.buf, contentType: cached.contentType };

    const existing = sbAudioInflight.get(id);
    if (existing) return existing;

    const task = (async () => {
      const signRes = await fetch(`https://online-soundboard.com/api/signed-url/${id}`, {
        method: 'POST',
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(10000),
      });
      if (!signRes.ok) {
        throw new Error(`sign_status:${signRes.status}`);
      }
      const signed = (await signRes.json()) as { url?: string };
      if (!signed.url || !isAllowedSoundboardMediaUrl(signed.url)) {
        throw new Error('invalid_signed_url');
      }

      const audioRes = await fetch(signed.url, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(15000),
      });
      if (!audioRes.ok) {
        throw new Error(`cdn_status:${audioRes.status}`);
      }

      const upstreamCt = audioRes.headers.get('content-type') || '';
      let buf: Buffer = Buffer.from(await audioRes.arrayBuffer());
      if (buf.byteLength === 0 || buf.byteLength > 20 * 1024 * 1024) {
        throw new Error('invalid_audio_size');
      }

      let contentType = detectAudioContentType(buf, signed.url, upstreamCt);
      const isFtypContainer = buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
      const isVideoMp4 =
        upstreamCt.toLowerCase().startsWith('video/') ||
        signed.url.split('?')[0].toLowerCase().endsWith('.mp4');

      // Strip video track & move moov atom to byte 0 so mobile/Safari/Chrome play instantly as pure audio/mp4
      if (isFtypContainer && (isVideoMp4 || upstreamCt.toLowerCase() === 'audio/mpeg')) {
        buf = await remuxMp4AudioFaststart(buf);
        contentType = detectAudioContentType(buf, '.m4a', 'audio/mp4');
      }

      setCachedSoundboardAudio(id, buf, contentType);
      return { buf, contentType };
    })();

    sbAudioInflight.set(id, task);
    try {
      return await task;
    } finally {
      sbAudioInflight.delete(id);
    }
  };

  app.get('/api/soundboard/audio/:id', async (req, res) => {
    const id = String(req.params.id || '');
    if (!/^\d{1,12}$/.test(id)) {
      res.status(400).json({ error: 'Invalid sound ID' });
      return;
    }

    try {
      const { buf, contentType } = await loadNormalizedSoundboardAudio(id);
      const total = buf.byteLength;
      const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : undefined;
      const range = resolveAudioByteRange(rangeHeader, total);

      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=600');

      if (range === 'unsatisfiable') {
        res.status(416);
        res.setHeader('Content-Range', `bytes */${total}`);
        res.end();
        return;
      }

      if (range) {
        const chunk = buf.subarray(range.start, range.end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${total}`);
        res.setHeader('Content-Length', String(chunk.byteLength));
        res.send(chunk);
        return;
      }

      res.status(200);
      res.setHeader('Content-Length', String(total));
      res.send(buf);
    } catch {
      res.status(502).json({ error: 'Audio stream error' });
    }
  });

  // ---------------------------------------------------------------------------
  // 3B. CONSOLE EMULATOR PLAYER (isolated headers for optional threaded cores)
  // ---------------------------------------------------------------------------
  app.get('/emu-player', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
      res.setHeader(k, v);
    }
    res.send(buildEmuPlayerHtml());
  });

  app.get('/dos-exe-player', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    for (const [k, v] of Object.entries(GAME_FRAME_ISOLATION_HEADERS)) {
      res.setHeader(k, v);
    }
    res.send(buildDosExePlayerHtml());
  });

  // ---------------------------------------------------------------------------
  // 3C. VIDEO LINK RESOLVER (YouTube & TikTok metadata + short-URL expansion)
  // ---------------------------------------------------------------------------
  app.get('/api/video/resolve', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl || !isAllowedVideoUrl(rawUrl)) {
      res.status(400).json({ error: 'Enter a valid YouTube or TikTok URL.' });
      return;
    }

    let parsed = parseVideoLink(rawUrl);
    if (!parsed) {
      res.status(400).json({ error: 'Unsupported YouTube or TikTok link format.' });
      return;
    }

    try {
      // Expand short TikTok URLs (vm.tiktok.com / vt.tiktok.com / tiktok.com/t/) safely
      if (parsed.platform === 'tiktok' && parsed.needsServerResolve) {
        let currentUrl = parsed.canonicalUrl;
        for (let hop = 0; hop < 4; hop++) {
          if (!isAllowedVideoUrl(currentUrl)) break;
          const r = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(7000),
          });
          const loc = r.headers.get('location');
          if (!loc) break;
          const resolved = new URL(loc, currentUrl).toString();
          if (!isAllowedVideoUrl(resolved)) break;
          currentUrl = resolved;
          const attempt = parseVideoLink(currentUrl);
          if (attempt && !attempt.needsServerResolve) {
            parsed = attempt;
            break;
          }
        }
      }

      if (parsed.needsServerResolve) {
        res.status(422).json({
          error: 'Could not extract the TikTok video ID from that short link. Try pasting the full tiktok.com/@user/video/... URL.',
        });
        return;
      }

      let title = parsed.platform === 'youtube' ? `YouTube Video (${parsed.id})` : `TikTok Video (${parsed.id})`;
      let author = parsed.platform === 'youtube' ? 'YouTube' : 'TikTok';
      let thumbnailUrl: string | null =
        parsed.platform === 'youtube' && parsed.kind !== 'playlist'
          ? `https://i.ytimg.com/vi/${encodeURIComponent(parsed.id)}/hqdefault.jpg`
          : null;

      try {
        const oembedEndpoint =
          parsed.platform === 'youtube'
            ? `https://www.youtube.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}&format=json`
            : `https://www.tiktok.com/oembed?url=${encodeURIComponent(parsed.canonicalUrl)}`;
        const metaRes = await fetch(oembedEndpoint, {
          headers: { 'User-Agent': UA },
          signal: AbortSignal.timeout(5000),
        });
        if (metaRes.ok) {
          const meta = (await metaRes.json()) as {
            title?: string;
            author_name?: string;
            thumbnail_url?: string;
          };
          if (typeof meta.title === 'string' && meta.title.trim()) {
            title = meta.title.trim().slice(0, 140);
          }
          if (typeof meta.author_name === 'string' && meta.author_name.trim()) {
            author = meta.author_name.trim().slice(0, 80);
          }
          if (typeof meta.thumbnail_url === 'string' && meta.thumbnail_url.startsWith('https://')) {
            thumbnailUrl = meta.thumbnail_url;
          }
        }
      } catch {
        // Metadata fetch is non-fatal; player still works directly
      }

      if (parsed.platform === 'tiktok' && !thumbnailUrl) {
        try {
          const pageRes = await fetch(parsed.canonicalUrl, {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(5000),
          });
          if (pageRes.ok) {
            const pageHtml = await pageRes.text();
            const match = pageHtml.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
            if (match) {
              const data = JSON.parse(match[1]) as {
                __DEFAULT_SCOPE__?: {
                  ['webapp.video-detail']?: {
                    itemInfo?: {
                      itemStruct?: {
                        desc?: string;
                        author?: { nickname?: string; uniqueId?: string };
                        video?: { cover?: string; originCover?: string };
                      };
                    };
                  };
                };
              };
              const item = data.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
              if (item?.desc?.trim()) title = item.desc.trim().slice(0, 140);
              if (item?.author?.nickname?.trim()) author = item.author.nickname.trim().slice(0, 80);
              const cover = item?.video?.originCover || item?.video?.cover;
              if (typeof cover === 'string' && cover.startsWith('https://')) {
                thumbnailUrl = cover;
              }
            }
          }
        } catch {
          // ignore
        }
      }

      setNoCdnCacheHeaders(res);
      res.json({
        ...parsed,
        title,
        author,
        thumbnailUrl,
      });
    } catch {
      res.status(502).json({ error: 'Could not resolve video link.' });
    }
  });

  // ---------------------------------------------------------------------------
  // 3D. LIVE YOUTUBE API & IMAGE PROXY (/api/youtube/*)
  // ---------------------------------------------------------------------------
  const ALLOWED_YT_CATEGORIES = new Set<YouTubeFeedCategory>([
    'all',
    'gaming',
    'music',
    'live',
    'sports',
    'tech',
    'news',
    'shorts',
  ]);
  const ALLOWED_YT_SEARCH_FILTERS = new Set<YouTubeSearchFilter>([
    'all',
    'videos',
    'shorts',
    'live',
    'channels',
    'recent',
  ]);
  const FALLBACK_YT_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" fill="none"><rect width="320" height="180" fill="#111520"/><rect x="136" y="72" width="48" height="36" rx="9" fill="#ff0033"/><path d="M155 82l14 8-14 8V82z" fill="#ffffff"/></svg>';

  app.get('/api/youtube/feed', async (req, res) => {
    const rawCat = String(req.query.category || 'all').trim().toLowerCase() as YouTubeFeedCategory;
    const category: YouTubeFeedCategory = ALLOWED_YT_CATEGORIES.has(rawCat) ? rawCat : 'all';
    const continuation = typeof req.query.continuation === 'string' ? req.query.continuation.trim().slice(0, 2048) : '';
    try {
      const data = await fetchYouTubeFeed(category, continuation || undefined);
      setNoCdnCacheHeaders(res);
      res.json(data);
    } catch {
      res.status(502).json({ error: 'Could not load YouTube feed right now.' });
    }
  });

  app.get('/api/youtube/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 160);
    const rawFilter = String(req.query.filter || 'all').trim().toLowerCase() as YouTubeSearchFilter;
    const filter: YouTubeSearchFilter = ALLOWED_YT_SEARCH_FILTERS.has(rawFilter) ? rawFilter : 'all';
    const continuation = typeof req.query.continuation === 'string' ? req.query.continuation.trim().slice(0, 2048) : '';
    if (!q && !continuation) {
      res.json({ videos: [], channels: [], continuation: null });
      return;
    }
    try {
      const data = await fetchYouTubeSearch(q, filter, continuation || undefined);
      setNoCdnCacheHeaders(res);
      res.json(data);
    } catch {
      res.status(502).json({ error: 'YouTube search failed. Please try again.' });
    }
  });

  app.get('/api/youtube/suggest', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 100);
    if (!q) {
      res.json({ suggestions: [] });
      return;
    }
    try {
      const suggestions = await fetchYouTubeSuggestions(q);
      setNoCdnCacheHeaders(res);
      res.json({ suggestions });
    } catch {
      res.json({ suggestions: [] });
    }
  });

  // ---------------------------------------------------------------------------
  // 3E. BLUEIFY MUSIC ENDPOINTS (own server YouTube Music + LRCLIB synced lyrics)
  // ---------------------------------------------------------------------------
  const blueifyLyricsCache = new Map<string, { at: number; data: BlueifyLyricsPayload }>();
  const BLUEIFY_HOME_QUERIES = [
    { section: 'Popular Songs', query: 'top hit songs 2025 official audio' },
    { section: 'New Releases', query: 'new music releases official audio' },
    { section: 'Hip-Hop & Rap', query: 'hip hop rap hits official audio' },
    { section: 'Pop & R&B', query: 'pop rnb hits official audio' },
    { section: 'Chill & Lo-Fi', query: 'lofi chill beats music' },
    { section: 'Electronic & Energy', query: 'edm electronic hits official audio' },
  ];

  function parseTrackArtistTitle(rawTitle: string, channelName: string): { title: string; artist: string } {
    const cleaned = String(rawTitle || '')
      .replace(/\s*[\(\[](?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|visualizer)|lyrics?|hd|4k|hq|mv|explicit|clean|prod\.?[^\)\]]*)[\)\]]\s*/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const fallbackArtist = String(channelName || 'Unknown Artist')
      .replace(/\s*-\s*Topic$/i, '')
      .replace(/VEVO$/i, '')
      .trim() || 'Unknown Artist';
    const sep = cleaned.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (sep && sep[1].length < 48 && sep[2].length < 80) {
      return { artist: sep[1].trim(), title: sep[2].trim() };
    }
    return { title: cleaned || rawTitle, artist: fallbackArtist };
  }

  function parseDurationSeconds(dur: string): number {
    const parts = String(dur || '').split(':').map((n) => Number(n));
    if (!parts.length || parts.some((n) => !Number.isFinite(n))) return 0;
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    return 0;
  }

  function mapYouTubeToBlueifyTrack(v: {
    videoId: string;
    title: string;
    channelName: string;
    thumbnail: string;
    duration: string;
    isShort?: boolean;
  }) {
    const { title, artist } = parseTrackArtistTitle(v.title, v.channelName);
    return {
      id: v.videoId,
      source: 'stream' as const,
      title,
      artist,
      album: '',
      duration: v.duration || '',
      durationSec: parseDurationSeconds(v.duration),
      thumb: v.thumbnail || `https://i.ytimg.com/vi/${encodeURIComponent(v.videoId)}/hqdefault.jpg`,
    };
  }

  function scoreStudioAudio(v: { title: string; channelName: string; duration: string; isLive?: boolean; isShort?: boolean }): number {
    if (v.isShort || v.isLive) return -1000;
    const t = String(v.title || '').toLowerCase();
    const ch = String(v.channelName || '').toLowerCase();
    let score = 0;
    // Strongly prefer clean album/Topic audio tracks (no cinematic video intros)
    if (ch.endsWith('- topic') || ch.includes(' - topic')) score += 60;
    if (/\bofficial\s+audio\b/.test(t)) score += 45;
    if (/\baudio\b/.test(t) && !/video/.test(t)) score += 22;
    if (/\blyric(s|\s*video)?\b/.test(t)) score += 18;
    if (/\bvisualizer\b/.test(t)) score += 12;
    // Strongly downrank music videos & alternate cuts that break lyric sync
    if (/\bofficial\s+(music\s+)?video\b/.test(t)) score -= 45;
    if (/\bmusic\s+video\b|\bm\/v\b|\bmv\b/.test(t)) score -= 35;
    if (/\b(live|concert|session|performance|tiny desk|acoustic|remix|slowed|sped\s*up|reverb|nightcore|cover|karaoke|instrumental|reaction|mashup|1\s*hour|10\s*hours|loop)\b/.test(t)) {
      score -= 60;
    }
    const secs = parseDurationSeconds(v.duration);
    if (secs >= 90 && secs <= 420) score += 10;
    else if (secs > 600) score -= 40;
    return score;
  }

  interface BikesenseTrackRaw {
    source?: string;
    id: string;
    title: string;
    artist: string;
    album?: string;
    duration: number;
    thumb: string;
  }

  function formatSec(sec: number): string {
    if (!Number.isFinite(sec) || sec <= 0) return '0:00';
    const m = Math.floor(sec / 60);
    const r = Math.floor(sec % 60);
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  function mapBikesenseTrack(t: BikesenseTrackRaw) {
    return {
      id: t.id,
      source: 'stream' as const,
      title: t.title || 'Unknown Title',
      artist: t.artist || 'Unknown Artist',
      album: t.album || '',
      duration: formatSec(t.duration || 0),
      durationSec: Number(t.duration || 0),
      thumb: t.thumb || `https://i.ytimg.com/vi/${encodeURIComponent(t.id)}/hqdefault.jpg`,
    };
  }

  let blueifyHomeCache: { at: number; sections: Array<{ section: string; tracks: ReturnType<typeof mapBikesenseTrack>[] }> } | null = null;

  // Bikesense exact audio stream endpoint (/api/sp/audio/:id)
  app.all('/api/sp/audio/:id', async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.status(405).end();
      return;
    }
    const rawId = String(req.params.id || '').trim();
    if (!rawId || rawId.length > 120 || !/^[\w-]+$/.test(rawId)) {
      res.status(400).send('invalid id');
      return;
    }
    const prepare = req.query.prepare === '1' ? '?prepare=1' : '';
    const upstreamUrl = `https://bikesense.org/api/sp/audio/${encodeURIComponent(rawId)}${prepare}`;
    const headers: Record<string, string> = {
      'User-Agent': UA,
      Referer: 'https://bikesense.org/pages/music.html',
    };
    if (req.headers.range) {
      headers['Range'] = req.headers.range;
    }

    const controller = new AbortController();
    const connectTimeout = setTimeout(() => controller.abort(), 25000);
    const onClientClose = () => {
      if (!res.writableFinished) {
        controller.abort();
      }
    };
    res.on('close', onClientClose);

    try {
      const upRes = await fetch(upstreamUrl, {
        method: req.method,
        headers,
        signal: controller.signal,
      });
      clearTimeout(connectTimeout);

      res.status(upRes.status);
      const ct = upRes.headers.get('content-type') || 'audio/mp4';
      res.setHeader('Content-Type', ct);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const cl = upRes.headers.get('content-length');
      if (cl) res.setHeader('Content-Length', cl);
      const cr = upRes.headers.get('content-range');
      if (cr) res.setHeader('Content-Range', cr);

      if (req.method === 'HEAD' || !upRes.body) {
        if (upRes.body) {
          void upRes.body.cancel().catch(() => {});
        }
        res.end();
        return;
      }
      const nodeStream = Readable.fromWeb(upRes.body as unknown as WebReadableStream);
      nodeStream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      res.on('error', () => {
        nodeStream.destroy();
      });
      nodeStream.pipe(res);
    } catch {
      clearTimeout(connectTimeout);
      if (!res.headersSent) {
        res.status(502).send('Audio stream error');
      } else if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Bikesense YTM home event-stream endpoint
  app.get('/api/music/ytm/home', async (req, res) => {
    const limit = Number(req.query.limit || 12);
    try {
      const upstreamUrl = `https://bikesense.org/api/music/ytm/home?limit=${encodeURIComponent(limit)}`;
      const upRes = await fetch(upstreamUrl, {
        headers: { 'User-Agent': UA, Referer: 'https://bikesense.org/pages/music.html' },
        signal: AbortSignal.timeout(15000),
      });
      res.status(upRes.status);
      res.setHeader('Content-Type', upRes.headers.get('content-type') || 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (!upRes.body) {
        res.end();
        return;
      }
      const nodeStream = Readable.fromWeb(upRes.body as unknown as WebReadableStream);
      nodeStream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Could not fetch music home' });
      }
    }
  });

  // Bikesense YTM search event-stream endpoint
  app.get('/api/music/ytm/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    const limit = Number(req.query.limit || 30);
    if (!q) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.end();
      return;
    }
    try {
      const upstreamUrl = `https://bikesense.org/api/music/ytm/search?q=${encodeURIComponent(q)}&limit=${encodeURIComponent(limit)}`;
      const upRes = await fetch(upstreamUrl, {
        headers: { 'User-Agent': UA, Referer: 'https://bikesense.org/pages/music.html' },
        signal: AbortSignal.timeout(15000),
      });
      res.status(upRes.status);
      res.setHeader('Content-Type', upRes.headers.get('content-type') || 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (!upRes.body) {
        res.end();
        return;
      }
      const nodeStream = Readable.fromWeb(upRes.body as unknown as WebReadableStream);
      nodeStream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      nodeStream.pipe(res);
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Search failed' });
      }
    }
  });

  // Bikesense music.html helper endpoints so its community/playlist checks don't 404
  app.get('/api/music/playlists', (_req, res) => {
    res.json({ playlists: [] });
  });
  app.get('/api/chat/music/playlists', (_req, res) => {
    res.json({ playlists: [] });
  });
  app.get('/api/chat/me', (_req, res) => {
    res.json({ user: null });
  });
  app.get('/__argon/renew', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send('<!doctype html><script>try{parent.postMessage({argonRenew:true},location.origin)}catch{}</script>');
  });

  // Blueify Home (fetches directly from bikesense YTM sections, with YouTube fallback)
  app.get('/api/blueify/home', async (_req, res) => {
    const now = Date.now();
    if (blueifyHomeCache && now - blueifyHomeCache.at < 15 * 60 * 1000 && blueifyHomeCache.sections.length > 0) {
      setNoCdnCacheHeaders(res);
      res.json({ sections: blueifyHomeCache.sections });
      return;
    }
    try {
      // 1. Try bikesense's exact YTM home endpoint
      const upRes = await fetch('https://bikesense.org/api/music/ytm/home?limit=12', {
        headers: { 'User-Agent': UA, Referer: 'https://bikesense.org/pages/music.html' },
        signal: AbortSignal.timeout(10000),
      });
      if (upRes.ok) {
        const text = await upRes.text();
        const sections: Array<{ section: string; tracks: ReturnType<typeof mapBikesenseTrack>[] }> = [];
        for (const line of text.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          try {
            const parsed = JSON.parse(line.slice(6)) as {
              section?: string;
              tracks?: BikesenseTrackRaw[];
            };
            if (parsed.section && Array.isArray(parsed.tracks) && parsed.tracks.length > 0) {
              sections.push({
                section: parsed.section,
                tracks: parsed.tracks.map(mapBikesenseTrack),
              });
            }
          } catch {
            // ignore malformed line
          }
        }
        if (sections.length > 0) {
          blueifyHomeCache = { at: now, sections };
          setNoCdnCacheHeaders(res);
          res.json({ sections });
          return;
        }
      }
    } catch {
      // fallback below
    }

    // 2. Fallback to clean studio search queries if bikesense home is temporarily slow
    try {
      const results = await Promise.all(
        BLUEIFY_HOME_QUERIES.map(async ({ section, query }) => {
          try {
            const data = await fetchYouTubeSearch(query, 'videos');
            const tracks = (data.videos || [])
              .filter((v) => !v.isShort && v.videoId && !v.isLive)
              .sort((a, b) => scoreStudioAudio(b) - scoreStudioAudio(a))
              .slice(0, 12)
              .map(mapYouTubeToBlueifyTrack);
            return { section, tracks };
          } catch {
            return { section, tracks: [] };
          }
        })
      );
      const sections = results.filter((s) => s.tracks.length > 0);
      if (sections.length > 0) {
        blueifyHomeCache = { at: now, sections };
      }
      setNoCdnCacheHeaders(res);
      res.json({ sections });
    } catch {
      res.status(502).json({ error: 'Could not load Blueify home right now.', sections: [] });
    }
  });

  // Blueify Search (fetches directly from bikesense YTM search, with YouTube fallback)
  app.get('/api/blueify/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 140);
    if (!q) {
      res.json({ tracks: [] });
      return;
    }
    try {
      // 1. Try bikesense's exact YTM search endpoint
      const upRes = await fetch(`https://bikesense.org/api/music/ytm/search?q=${encodeURIComponent(q)}&limit=30`, {
        headers: { 'User-Agent': UA, Referer: 'https://bikesense.org/pages/music.html' },
        signal: AbortSignal.timeout(8000),
      });
      if (upRes.ok) {
        const text = await upRes.text();
        const tracks: ReturnType<typeof mapBikesenseTrack>[] = [];
        for (const line of text.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          try {
            const t = JSON.parse(line.slice(6)) as BikesenseTrackRaw;
            if (t && t.id) {
              tracks.push(mapBikesenseTrack(t));
            }
          } catch {
            // ignore malformed line
          }
        }
        if (tracks.length > 0) {
          setNoCdnCacheHeaders(res);
          res.json({ tracks });
          return;
        }
      }
    } catch {
      // fallback below
    }

    // 2. Fallback to clean studio search queries if bikesense search is temporarily slow
    try {
      const data = await fetchYouTubeSearch(`${q} official audio`, 'videos');
      const tracks = (data.videos || [])
        .filter((v) => !v.isShort && v.videoId && !v.isLive)
        .sort((a, b) => scoreStudioAudio(b) - scoreStudioAudio(a))
        .slice(0, 24)
        .map(mapYouTubeToBlueifyTrack);
      setNoCdnCacheHeaders(res);
      res.json({ tracks });
    } catch {
      res.status(502).json({ error: 'Song search failed.', tracks: [] });
    }
  });

  app.get('/api/blueify/lyrics/:cacheKey?', async (req, res) => {
    setNoCdnCacheHeaders(res);
    res.setHeader('Vary', '*');
    const artist = String(req.query.artist || '').trim().slice(0, 100);
    const title = String(req.query.title || '').trim().slice(0, 120);
    const reqDuration = Number(req.query.duration || 0);
    if (!title) {
      res.json({ syncedLyrics: null, plainLyrics: null, duration: null });
      return;
    }
    const durBucket = Number.isFinite(reqDuration) && reqDuration > 0 ? Math.round(reqDuration) : 0;
    const cacheKey = `${artist.toLowerCase()}::${title.toLowerCase()}::${durBucket}`;
    const cached = blueifyLyricsCache.get(cacheKey);
    const hasHitContent = Boolean(cached?.data?.syncedLyrics || cached?.data?.plainLyrics);
    const maxAgeMs = hasHitContent ? 60 * 60 * 1000 : 90 * 1000;
    if (cached && Date.now() - cached.at < maxAgeMs) {
      res.json(cached.data);
      return;
    }
    try {
      const payload = await fetchBlueifyLyrics(artist, title, durBucket);
      if (blueifyLyricsCache.size > 300) {
        const firstKey = blueifyLyricsCache.keys().next().value;
        if (firstKey) blueifyLyricsCache.delete(firstKey);
      }
      blueifyLyricsCache.set(cacheKey, { at: Date.now(), data: payload });
      res.json(payload);
    } catch {
      res.json({ syncedLyrics: null, plainLyrics: null, duration: null });
    }
  });

  app.get('/api/youtube/watch', async (req, res) => {
    const v = String(req.query.v || '').trim();
    if (!isValidYouTubeId(v)) {
      res.status(400).json({ error: 'Invalid YouTube video ID.' });
      return;
    }
    try {
      const data = await fetchYouTubeWatch(v);
      setNoCdnCacheHeaders(res);
      res.json(data);
    } catch {
      res.status(502).json({ error: 'Could not load video details from YouTube.' });
    }
  });

  app.get('/api/youtube/comments', async (req, res) => {
    const token = String(req.query.token || '').trim();
    if (!token || token.length > 2048) {
      res.status(400).json({ error: 'Invalid comments continuation token.' });
      return;
    }
    try {
      const data = await fetchYouTubeComments(token);
      setNoCdnCacheHeaders(res);
      res.json(data);
    } catch {
      res.status(502).json({ error: 'Could not load comments.' });
    }
  });

  app.get('/api/youtube/channel', async (req, res) => {
    const id = String(req.query.id || '').trim();
    const continuation = typeof req.query.continuation === 'string' ? req.query.continuation.trim().slice(0, 2048) : '';
    const isHandle = /^@?[a-zA-Z0-9._-]{2,50}$/.test(id);
    if (!id || (!isValidChannelId(id) && !isHandle)) {
      res.status(400).json({ error: 'Invalid YouTube channel ID or handle.' });
      return;
    }
    try {
      const data = await fetchYouTubeChannel(id, continuation || undefined);
      setNoCdnCacheHeaders(res);
      res.json(data);
    } catch {
      res.status(502).json({ error: 'Could not load YouTube channel.' });
    }
  });

  app.get('/api/youtube/subscriptions', async (req, res) => {
    const rawIds = String(req.query.ids || '').trim();
    if (!rawIds) {
      res.json({ videos: [] });
      return;
    }
    const ids = rawIds
      .split(',')
      .map((s) => s.trim())
      .filter((s) => isValidChannelId(s))
      .slice(0, 12);
    if (ids.length === 0) {
      res.json({ videos: [] });
      return;
    }
    try {
      const videos = await fetchYouTubeSubscriptions(ids);
      setNoCdnCacheHeaders(res);
      res.json({ videos });
    } catch {
      res.status(502).json({ error: 'Could not load subscriptions feed.' });
    }
  });

  const handleYouTubeImg = async (rawUrl: string, isPathKeyed: boolean, res: express.Response) => {
    const setCache = (maxAgeSec: number) => {
      if (isPathKeyed) {
        res.setHeader('Cache-Control', `public, max-age=${maxAgeSec}`);
      } else {
        setNoCdnCacheHeaders(res);
      }
    };

    if (!rawUrl || !isAllowedYouTubeImageUrl(rawUrl)) {
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      setCache(3600);
      res.send(FALLBACK_YT_SVG);
      return;
    }

    const normalizedUrl = rawUrl.startsWith('//') ? `https:${rawUrl}` : rawUrl;
    const cacheKey = `ytimg:${normalizedUrl}`;
    const cached = getCachedImage(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      setCache(86400);
      res.send(cached.buf);
      return;
    }

    try {
      const upstream = await fetch(normalizedUrl, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(8000),
      });
      const ct = upstream.headers.get('content-type') || 'image/jpeg';
      const cl = Number(upstream.headers.get('content-length') || '0');
      if (upstream.ok && ct.toLowerCase().startsWith('image/') && cl <= 5 * 1024 * 1024) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (buf.byteLength > 0 && buf.byteLength <= 5 * 1024 * 1024) {
          setCachedImage(cacheKey, buf, ct);
          res.setHeader('Content-Type', ct);
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
          setCache(86400);
          res.send(buf);
          return;
        }
      }
    } catch {
      // Serve fallback SVG cleanly
    }

    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    setCache(1800);
    res.send(FALLBACK_YT_SVG);
  };

  app.get('/api/youtube/img/p/*', async (req, res) => {
    const encoded = req.originalUrl.slice('/api/youtube/img/p/'.length);
    const decoded = decodeProxyTargetPath(encoded);
    await handleYouTubeImg(decoded || '', true, res);
  });

  app.get('/api/youtube/img', async (req, res) => {
    const rawUrl = String(req.query.url || '').trim();
    await handleYouTubeImg(rawUrl, false, res);
  });

  // ---------------------------------------------------------------------------
  // 3E. LIVE TIKTOK API, STREAMING MEDIA PROXY & IMAGE PROXY (/api/tiktok/*)
  // ---------------------------------------------------------------------------
  const ALLOWED_TT_CATEGORIES = new Set<TikTokFeedCategory>([
    'foryou',
    ...(Object.keys(TIKTOK_CATEGORY_TAGS) as Array<Exclude<TikTokFeedCategory, 'foryou'>>),
  ]);
  const FALLBACK_TT_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 320" fill="none"><rect width="180" height="320" fill="#111520"/><path d="M104 120c2 10 9 18 19 20v14c-7-1-13-3-19-7v31a26 26 0 1 1-22-26v15a11 11 0 1 0 8 11V120h14z" fill="#25f4ee" opacity="0.85"/><path d="M100 124c2 10 9 18 19 20v14c-7-1-13-3-19-7v31a26 26 0 1 1-22-26v15a11 11 0 1 0 8 11V124h14z" fill="#fe2c55" opacity="0.75"/></svg>';

  async function fetchTikTokCdnSafe(
    initialUrl: string,
    extraHeaders: Record<string, string>,
    timeoutMs: number
  ): Promise<Response> {
    let currentUrl = initialUrl;
    for (let hop = 0; hop < 4; hop++) {
      if (!isAllowedTikTokMediaUrl(currentUrl)) {
        throw new Error('Blocked redirect to disallowed host');
      }
      const upstream = await fetch(currentUrl, {
        headers: {
          'User-Agent': UA,
          Referer: 'https://www.tiktok.com/',
          ...extraHeaders,
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get('location');
        if (!location) throw new Error('Redirect without location');
        const nextUrl = new URL(location, currentUrl).toString();
        if (!isAllowedTikTokMediaUrl(nextUrl)) {
          throw new Error('Blocked redirect to disallowed host');
        }
        currentUrl = nextUrl;
        continue;
      }
      return upstream;
    }
    throw new Error('Too many redirects');
  }

  app.get('/api/tiktok/feed', async (req, res) => {
    const rawCat = String(req.query.category || 'foryou').trim().toLowerCase() as TikTokFeedCategory;
    const category: TikTokFeedCategory = ALLOWED_TT_CATEGORIES.has(rawCat) ? rawCat : 'foryou';
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim().slice(0, 18) : '0';
    const region = typeof req.query.region === 'string' ? req.query.region.trim().slice(0, 2) : 'US';
    try {
      const data = await fetchTikTokFeed(category, cursor, region);
      setNoCdnCacheHeaders(res);
      res.json(data);
    } catch {
      res.status(502).json({ error: 'Could not load TikTok feed right now.' });
    }
  });

  app.get('/api/tiktok/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 240);
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim().slice(0, 18) : '0';
    if (!q) {
      res.json({ videos: [], cursor: '0', hasMore: false });
      return;
    }
    try {
      const data = await fetchTikTokSearch(q, cursor);
      setNoCdnCacheHeaders(res);
      res.json(data);
    } catch {
      res.status(502).json({ error: 'TikTok search failed. Try a #hashtag or paste a TikTok link.' });
    }
  });

  app.get('/api/tiktok/video', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const rawId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const target = rawId || rawUrl;
    if (!target || (!isValidTikTokId(target) && !isAllowedTikTokVideoUrl(target))) {
      res.status(400).json({ error: 'Invalid TikTok video URL or ID.' });
      return;
    }
    try {
      const video = await fetchTikTokVideo(target);
      setNoCdnCacheHeaders(res);
      res.json({ video });
    } catch {
      res.status(502).json({ error: 'Could not load that TikTok video.' });
    }
  });

  app.get('/api/tiktok/comments', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const rawId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor.trim().slice(0, 18) : '0';
    const target = rawId || rawUrl;
    if (!target || (!isValidTikTokId(target) && !isAllowedTikTokVideoUrl(target))) {
      res.status(400).json({ error: 'Invalid TikTok video URL or ID.' });
      return;
    }
    try {
      const data = await fetchTikTokComments(target, cursor);
      setNoCdnCacheHeaders(res);
      res.json(data);
    } catch {
      res.status(502).json({ error: 'Could not load comments right now.' });
    }
  });

  app.get('/api/tiktok/profile', async (req, res) => {
    const rawHandle = typeof req.query.handle === 'string' ? req.query.handle.trim() : '';
    const handle = sanitizeTikTokHandle(rawHandle);
    if (!handle) {
      res.status(400).json({ error: 'Invalid TikTok username.' });
      return;
    }
    try {
      const data = await fetchTikTokCreatorProfile(handle);
      setNoCdnCacheHeaders(res);
      res.json(data);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Could not load TikTok creator profile.',
      });
    }
  });

  const handleTikTokMedia = async (rawUrl: string, isPathKeyed: boolean, req: express.Request, res: express.Response) => {
    if (!rawUrl || !isAllowedTikTokMediaUrl(rawUrl)) {
      res.status(400).json({ error: 'Invalid media URL.' });
      return;
    }

    const reqRange = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
    const safeHeaders: Record<string, string> = {};
    if (reqRange && /^bytes=\d{0,15}-\d{0,15}$/.test(reqRange)) {
      safeHeaders.Range = reqRange;
    }

    try {
      const upstream = await fetchTikTokCdnSafe(rawUrl, safeHeaders, 15000);
      if (!upstream.ok && upstream.status !== 206) {
        res.status(upstream.status === 404 || upstream.status === 403 ? 404 : 502).json({
          error: 'TikTok video stream unavailable.',
        });
        return;
      }

      const rawCt = (upstream.headers.get('content-type') || '').toLowerCase();
      let safeCt = rawCt.startsWith('video/') || rawCt.startsWith('audio/')
        ? rawCt
        : 'video/mp4';

      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');

      if (!upstream.body) {
        res.status(upstream.status === 206 ? 206 : 200);
        res.setHeader('Content-Type', safeCt);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.end();
        return;
      }

      // Sniff first chunk to fix mislabeled MP3 audio streams (TikTok photo posts)
      const reader = (upstream.body as unknown as WebReadableStream<Uint8Array>).getReader();
      const first = await reader.read();
      if (first.value && first.value.byteLength >= 3) {
        const b = first.value;
        const isId3 = b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33;
        const isMp3Sync = b[0] === 0xff && (b[1] & 0xe0) === 0xe0;
        if (isId3 || isMp3Sync) {
          safeCt = 'audio/mpeg';
        }
      }

      res.status(upstream.status === 206 ? 206 : 200);
      res.setHeader('Content-Type', safeCt);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      if (isPathKeyed) {
        res.setHeader('Cache-Control', 'public, max-age=900');
      } else {
        setNoCdnCacheHeaders(res);
      }

      if (contentLength && /^\d+$/.test(contentLength)) {
        res.setHeader('Content-Length', contentLength);
      }
      if (contentRange && /^bytes\s+(\d+-\d+|\*)\/(\d+|\*)$/i.test(contentRange)) {
        res.setHeader('Content-Range', contentRange);
      }

      let closed = false;
      const onClose = () => {
        closed = true;
        void reader.cancel().catch(() => {});
      };
      req.on('close', onClose);

      if (first.value && !closed) {
        res.write(Buffer.from(first.value));
      }
      if (first.done) {
        res.end();
        return;
      }

      try {
        while (!closed) {
          const { value, done } = await reader.read();
          if (done || closed) break;
          if (value && value.byteLength > 0) {
            if (!res.write(Buffer.from(value))) {
              await new Promise<void>((resolve) => {
                const doneDrain = () => {
                  res.off('drain', doneDrain);
                  res.off('close', doneDrain);
                  resolve();
                };
                res.on('drain', doneDrain);
                res.on('close', doneDrain);
              });
            }
          }
        }
      } finally {
        req.off('close', onClose);
        if (!res.writableEnded) res.end();
      }
    } catch {
      if (!res.headersSent) {
        res.status(502).json({ error: 'Could not stream TikTok media.' });
      } else {
        res.end();
      }
    }
  };

  app.get('/api/tiktok/media/p/*', async (req, res) => {
    const encoded = req.originalUrl.slice('/api/tiktok/media/p/'.length);
    const decoded = decodeProxyTargetPath(encoded);
    await handleTikTokMedia(decoded || '', true, req, res);
  });

  app.get('/api/tiktok/media', async (req, res) => {
    const rawUrl = typeof req.query.u === 'string' ? req.query.u.trim() : '';
    await handleTikTokMedia(rawUrl, false, req, res);
  });

  const handleTikTokImg = async (rawUrl: string, isPathKeyed: boolean, res: express.Response) => {
    const setCache = (maxAgeSec: number) => {
      if (isPathKeyed) {
        res.setHeader('Cache-Control', `public, max-age=${maxAgeSec}`);
      } else {
        setNoCdnCacheHeaders(res);
      }
    };

    if (!rawUrl || !isAllowedTikTokImageUrl(rawUrl)) {
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      setCache(3600);
      res.send(FALLBACK_TT_SVG);
      return;
    }

    const cacheKey = `ttimg:${rawUrl}`;
    const cached = getCachedImage(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      setCache(86400);
      res.send(cached.buf);
      return;
    }

    try {
      const upstream = await fetchTikTokCdnSafe(
        rawUrl,
        { Accept: 'image/webp,image/avif,image/jpeg,image/png;q=0.9,*/*;q=0.8' },
        8000
      );
      const ct = (upstream.headers.get('content-type') || 'image/webp').toLowerCase();
      const cl = Number(upstream.headers.get('content-length') || '0');
      const isRenderableImage = ct.startsWith('image/') && !ct.includes('heic') && !ct.includes('heif');
      if (upstream.ok && isRenderableImage && cl <= 5 * 1024 * 1024) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        if (buf.byteLength > 0 && buf.byteLength <= 5 * 1024 * 1024) {
          setCachedImage(cacheKey, buf, ct);
          res.setHeader('Content-Type', ct);
          res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
          setCache(86400);
          res.send(buf);
          return;
        }
      }
    } catch {
      // Serve fallback SVG cleanly
    }

    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    setCache(1800);
    res.send(FALLBACK_TT_SVG);
  };

  app.get('/api/tiktok/img/p/*', async (req, res) => {
    const encoded = req.originalUrl.slice('/api/tiktok/img/p/'.length);
    const decoded = decodeProxyTargetPath(encoded);
    await handleTikTokImg(decoded || '', true, res);
  });

  app.get('/api/tiktok/img', async (req, res) => {
    const rawUrl = typeof req.query.u === 'string' ? req.query.u.trim() : '';
    await handleTikTokImg(rawUrl, false, res);
  });



  // Return clean JSON 404 for unknown /api/* endpoints instead of SPA index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // ---------------------------------------------------------------------------
  // 4. FRONTEND SERVING (Vite middlewares in dev, dist/ in production)
  // ---------------------------------------------------------------------------
  app.use(express.static(path.resolve(__dirname, 'public'), { maxAge: 0 }));

  if (!IS_PROD) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { maxAge: '1h' }));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('CDN-Cache-Control', 'no-store');
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`StudyMath server running on http://0.0.0.0:${PORT}`);
    void warmDosZoneEngine();
    void warmBoxedWineEngine();
  });
}

startServer().catch((err) => {
  console.error('Failed to start StudyMath server:', err);
  process.exit(1);
});
