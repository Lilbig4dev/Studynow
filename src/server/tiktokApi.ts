import { parseVideoLink } from '../utils/videoLinkParser.ts';
import { encodeProxyTargetPath } from '../utils/proxyPathCodec.ts';

const TIKWM_BASE = 'https://www.tikwm.com/api';
const TIKTOK_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

export const TIKTOK_ALLOWED_MEDIA_SUFFIXES = [
  '.tiktokcdn.com',
  '.tiktokcdn-us.com',
  '.tiktokcdn-eu.com',
  '.tiktokv.com',
  '.tiktokv.us',
  '.tiktokv.eu',
  '.muscdn.com',
  '.byteoversea.com',
  '.ibytedtos.com',
  '.ibyteimg.com',
  '.ttwstatic.com',
  '.byteicdn.com',
  '.tikwm.com',
] as const;

export const TIKTOK_ALLOWED_EXACT_HOSTS = new Set<string>([
  'www.tikwm.com',
  'tikwm.com',
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
]);

export type TikTokFeedCategory =
  | 'foryou'
  | 'gaming'
  | 'funny'
  | 'music'
  | 'sports'
  | 'food'
  | 'dance'
  | 'tech'
  | 'memes'
  | 'minecraft';

export const TIKTOK_CATEGORY_TAGS: Record<Exclude<TikTokFeedCategory, 'foryou'>, string> = {
  gaming: 'gaming',
  funny: 'funny',
  music: 'music',
  sports: 'sports',
  food: 'food',
  dance: 'dance',
  tech: 'tech',
  memes: 'memes',
  minecraft: 'minecraft',
};

export interface TikTokAuthor {
  id: string;
  uniqueId: string;
  nickname: string;
  avatar: string;
  verified?: boolean;
}

export interface TikTokMusicInfo {
  id: string;
  title: string;
  author: string;
  cover: string;
  original: boolean;
  duration: number;
}

export type TikTokStreamCodec = 'avc1' | 'hvc1' | 'audio' | 'unknown';

export interface TikTokVideoItem {
  videoId: string;
  region: string;
  title: string;
  cover: string;
  duration: number;
  playUrl: string;
  canonicalUrl: string;
  createTime: number;
  publishedAgo: string;
  playCount: number;
  diggCount: number;
  commentCount: number;
  shareCount: number;
  collectCount: number;
  viewsLabel: string;
  likesLabel: string;
  commentsLabel: string;
  sharesLabel: string;
  savesLabel: string;
  author: TikTokAuthor;
  music: TikTokMusicInfo | null;
  isPhotoPost: boolean;
  images: string[];
  codec: TikTokStreamCodec;
  sizeBytes: number;
}

export interface TikTokCreatorProfile {
  id: string;
  uniqueId: string;
  nickname: string;
  avatar: string;
  verified: boolean;
  signature: string;
  followerCount: number;
  followingCount: number;
  heartCount: number;
  videoCount: number;
  followersLabel: string;
  followingLabel: string;
  likesLabel: string;
  videosLabel: string;
  privateAccount: boolean;
  profileUrl: string;
  embedProfileUrl: string;
}

export interface TikTokProfileVideoStub {
  videoId: string;
  title: string;
  cover: string;
  playCount: number;
  viewsLabel: string;
  width: number;
  height: number;
  canonicalUrl: string;
  authorUniqueId: string;
}

export interface TikTokCreatorProfileResponse {
  profile: TikTokCreatorProfile;
  videos: TikTokProfileVideoStub[];
  source: 'embed' | 'page';
  rateLimited?: boolean;
}

export interface TikTokCommentItem {
  commentId: string;
  videoId: string;
  text: string;
  createTime: number;
  publishedAgo: string;
  diggCount: number;
  likesLabel: string;
  replyCount: number;
  user: {
    id: string;
    uniqueId: string;
    nickname: string;
    avatar: string;
    verified: boolean;
  };
}

export interface TikTokFeedResponse {
  videos: TikTokVideoItem[];
  cursor: string;
  hasMore: boolean;
  sourceLabel?: string;
  challenge?: {
    id: string;
    name: string;
    viewCount: number;
    userCount: number;
    desc: string;
  };
}

export interface TikTokCommentsResponse {
  comments: TikTokCommentItem[];
  cursor: string;
  hasMore: boolean;
  total: number;
}

function isDisallowedIpOrLocalhost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export function isValidTikTokId(id: string): boolean {
  return /^\d{8,24}$/.test(String(id || '').trim());
}

export function isAllowedTikTokMediaUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    const host = parsed.hostname.toLowerCase();
    if (isDisallowedIpOrLocalhost(host)) return false;
    if (TIKTOK_ALLOWED_EXACT_HOSTS.has(host)) return true;
    return TIKTOK_ALLOWED_MEDIA_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

export function isAllowedTikTokImageUrl(rawUrl: string): boolean {
  return isAllowedTikTokMediaUrl(rawUrl);
}

export function isAllowedTikTokVideoUrl(rawUrl: string): boolean {
  const parsed = parseVideoLink(String(rawUrl || '').trim());
  return Boolean(parsed && parsed.platform === 'tiktok');
}

export function sanitizeTikTokHandle(rawHandle: string): string {
  const trimmed = String(rawHandle || '').trim();
  if (!trimmed) return '';
  const urlMatch = trimmed.match(/^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([a-zA-Z0-9._-]{1,40})(?:\/|$|\?)/i);
  const candidate = urlMatch ? urlMatch[1] : trimmed.replace(/^@+/, '');
  if (!/^[a-zA-Z0-9._-]{1,40}$/.test(candidate)) return '';
  if (candidate.includes('..') || candidate === '.' || candidate === '-') return '';
  return candidate;
}

export function isTikTokProfileInput(rawInput: string): string | null {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('@') && !trimmed.includes(' ')) {
    const h = sanitizeTikTokHandle(trimmed);
    return h || null;
  }
  const urlMatch = trimmed.match(/^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([a-zA-Z0-9._-]{1,40})\/?(?:\?.*)?$/i);
  if (urlMatch && !trimmed.includes('/video/')) {
    return sanitizeTikTokHandle(urlMatch[1]) || null;
  }
  return null;
}

/**
 * Inspects initial MP4 / MP3 header bytes to distinguish H.264 (avc1),
 * HEVC/ByteVC1 (hvc1/hev1), and MP3 audio-only streams.
 */
export function sniffStreamCodecFromBytes(buf: Uint8Array): TikTokStreamCodec {
  if (!buf || buf.byteLength < 12) return 'unknown';
  const ascii = Buffer.from(buf).toString('latin1');
  if (ascii.startsWith('ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) {
    return 'audio';
  }
  if (ascii.includes('avc1') || ascii.includes('avc3')) {
    return 'avc1';
  }
  if (ascii.includes('hvc1') || ascii.includes('hev1') || ascii.includes('dvh1')) {
    return 'hvc1';
  }
  return 'unknown';
}

export function sanitizeChallengeSlug(rawQuery: string): string {
  return String(rawQuery || '')
    .trim()
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 50);
}

export function buildChallengeCandidates(rawQuery: string): string[] {
  const trimmed = String(rawQuery || '').trim().toLowerCase().replace(/^#+/, '');
  if (!trimmed) return [];
  const compact = sanitizeChallengeSlug(trimmed);
  const candidates: string[] = [];
  if (compact) candidates.push(compact);

  const tokens = trimmed
    .split(/[\s\-/]+/)
    .map((t) => sanitizeChallengeSlug(t))
    .filter((t) => t.length >= 2);

  if (tokens.length >= 2) {
    const joined2 = sanitizeChallengeSlug(tokens[0] + tokens[1]);
    if (joined2 && !candidates.includes(joined2)) candidates.push(joined2);
    for (const tok of tokens) {
      if (!candidates.includes(tok)) candidates.push(tok);
    }
  }
  return candidates.slice(0, 4);
}

export function formatCompactCount(count: number | string | null | undefined): string {
  const n = typeof count === 'number' ? count : Number(count);
  if (!Number.isFinite(n) || n < 0) return '0';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.floor(n));
}

export function formatRelativeUnixTime(unixSeconds: number): string {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return '';
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000 - unixSeconds));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  const years = Math.floor(days / 365);
  return `${years}y ago`;
}

export function buildTikTokMediaProxyUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (!isAllowedTikTokMediaUrl(normalized)) return '';
  return `/api/tiktok/media/p/${encodeProxyTargetPath(normalized)}`;
}

export function buildTikTokImageProxyUrl(rawUrl?: string | null): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (!isAllowedTikTokImageUrl(normalized)) return '';
  return `/api/tiktok/img/p/${encodeProxyTargetPath(normalized)}`;
}

function toSafeInt(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

function safeUniqueId(raw: unknown): string {
  const s = String(raw || '').trim().replace(/^@+/, '');
  if (!s) return 'tiktok';
  return s.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 60) || 'tiktok';
}

export function normalizeTikTokVideo(raw: Record<string, unknown> | null | undefined): TikTokVideoItem | null {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.is_ad === true) return null;

  const videoId = String(raw.video_id || raw.id || '').trim();
  if (!isValidTikTokId(videoId)) return null;

  const rawPlay =
    typeof raw.play === 'string' && raw.play.trim()
      ? raw.play.trim()
      : typeof raw.wmplay === 'string' && raw.wmplay.trim()
        ? raw.wmplay.trim()
        : '';

  const playUrl = buildTikTokMediaProxyUrl(rawPlay);
  const rawCover =
    typeof raw.cover === 'string' && raw.cover.trim()
      ? raw.cover.trim()
      : typeof raw.origin_cover === 'string'
        ? raw.origin_cover.trim()
        : '';

  const authorObj = (raw.author && typeof raw.author === 'object' ? raw.author : {}) as Record<string, unknown>;
  const uniqueId = safeUniqueId(authorObj.unique_id || authorObj.uniqueId);
  const nickname = String(authorObj.nickname || uniqueId).trim().slice(0, 80) || uniqueId;
  const authorId = String(authorObj.id || uniqueId).trim().slice(0, 40);
  const avatar = buildTikTokImageProxyUrl(
    typeof authorObj.avatar === 'string' ? authorObj.avatar : ''
  );

  const musicRaw =
    raw.music_info && typeof raw.music_info === 'object'
      ? (raw.music_info as Record<string, unknown>)
      : null;

  const music: TikTokMusicInfo | null = musicRaw
    ? {
        id: String(musicRaw.id || '').trim(),
        title: String(musicRaw.title || 'Original sound').trim().slice(0, 120),
        author: String(musicRaw.author || nickname).trim().slice(0, 80),
        cover: buildTikTokImageProxyUrl(typeof musicRaw.cover === 'string' ? musicRaw.cover : ''),
        original: Boolean(musicRaw.original),
        duration: toSafeInt(musicRaw.duration),
      }
    : null;

  const playCount = toSafeInt(raw.play_count);
  const diggCount = toSafeInt(raw.digg_count);
  const commentCount = toSafeInt(raw.comment_count);
  const shareCount = toSafeInt(raw.share_count);
  const collectCount = toSafeInt(raw.collect_count);
  const createTime = toSafeInt(raw.create_time);
  const sizeBytes = toSafeInt(raw.size);

  const rawImages = Array.isArray(raw.images) ? raw.images : [];
  const images = rawImages
    .map((u) => (typeof u === 'string' ? buildTikTokImageProxyUrl(u) : ''))
    .filter((u): u is string => Boolean(u))
    .slice(0, 35);
  const isPhotoPost = images.length > 0;

  return {
    videoId,
    region: String(raw.region || 'US').trim().toUpperCase().slice(0, 6),
    title: String(raw.title || '').trim().slice(0, 600),
    cover: buildTikTokImageProxyUrl(rawCover) || images[0] || '',
    duration: toSafeInt(raw.duration),
    playUrl,
    canonicalUrl: `https://www.tiktok.com/@${encodeURIComponent(uniqueId)}/video/${videoId}`,
    createTime,
    publishedAgo: formatRelativeUnixTime(createTime),
    playCount,
    diggCount,
    commentCount,
    shareCount,
    collectCount,
    viewsLabel: formatCompactCount(playCount),
    likesLabel: formatCompactCount(diggCount),
    commentsLabel: formatCompactCount(commentCount),
    sharesLabel: formatCompactCount(shareCount),
    savesLabel: formatCompactCount(collectCount),
    author: {
      id: authorId,
      uniqueId,
      nickname,
      avatar,
      verified: Boolean(authorObj.verified),
    },
    music,
    isPhotoPost,
    images,
    codec: isPhotoPost ? 'audio' : 'unknown',
    sizeBytes,
  };
}

export function normalizeTikTokComment(raw: Record<string, unknown> | null | undefined): TikTokCommentItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const commentId = String(raw.id || '').trim();
  const text = String(raw.text || '').trim();
  if (!commentId || !text) return null;

  const userObj = (raw.user && typeof raw.user === 'object' ? raw.user : {}) as Record<string, unknown>;
  const uniqueId = safeUniqueId(userObj.unique_id || userObj.uniqueId);
  const nickname = String(userObj.nickname || uniqueId).trim().slice(0, 80) || uniqueId;
  const diggCount = toSafeInt(raw.digg_count);
  const createTime = toSafeInt(raw.create_time);

  return {
    commentId,
    videoId: String(raw.video_id || '').trim(),
    text: text.slice(0, 1000),
    createTime,
    publishedAgo: formatRelativeUnixTime(createTime),
    diggCount,
    likesLabel: formatCompactCount(diggCount),
    replyCount: toSafeInt(raw.reply_total),
    user: {
      id: String(userObj.id || uniqueId).trim().slice(0, 40),
      uniqueId,
      nickname,
      avatar: buildTikTokImageProxyUrl(typeof userObj.avatar === 'string' ? userObj.avatar : ''),
      verified: Boolean(userObj.verified),
    },
  };
}

interface TikWmEnvelope<T> {
  code?: number;
  msg?: string;
  data?: T;
}

async function fetchTikWmJson<T>(pathAndQuery: string, timeoutMs = 12000): Promise<T> {
  const res = await fetch(`${TIKWM_BASE}${pathAndQuery}`, {
    headers: {
      'User-Agent': TIKTOK_UA,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`TikTok upstream returned HTTP ${res.status}`);
  }
  const text = await res.text();
  if (text.trimStart().startsWith('<')) {
    throw new Error('TikTok upstream returned a challenge page instead of JSON');
  }
  let parsed: TikWmEnvelope<T>;
  try {
    parsed = JSON.parse(text) as TikWmEnvelope<T>;
  } catch {
    throw new Error('TikTok upstream returned invalid JSON');
  }
  if (parsed.code !== 0 || parsed.data === undefined || parsed.data === null) {
    throw new Error(parsed.msg || 'TikTok upstream returned an error');
  }
  return parsed.data;
}

const CHALLENGE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CHALLENGE_CACHE_MAX = 250;
const challengeCache = new Map<
  string,
  {
    id: string;
    name: string;
    viewCount: number;
    userCount: number;
    desc: string;
    expiresAt: number;
  }
>();

const FEED_CACHE_TTL_MS = 60 * 1000;
const FEED_CACHE_MAX = 60;
const feedCache = new Map<string, { payload: TikTokFeedResponse; expiresAt: number }>();

function setCachedFeed(key: string, payload: TikTokFeedResponse) {
  if (feedCache.size >= FEED_CACHE_MAX) {
    const oldest = feedCache.keys().next().value;
    if (oldest) feedCache.delete(oldest);
  }
  feedCache.set(key, { payload, expiresAt: Date.now() + FEED_CACHE_TTL_MS });
}

async function resolveChallengeInfo(slug: string) {
  const clean = sanitizeChallengeSlug(slug);
  if (!clean) return null;

  const hit = challengeCache.get(clean);
  if (hit && Date.now() < hit.expiresAt) {
    return hit;
  }

  const data = await fetchTikWmJson<Record<string, unknown>>(
    `/challenge/info?challenge_name=${encodeURIComponent(clean)}`,
    8000
  );
  const id = String(data.id || '').trim();
  if (!/^\d{3,24}$/.test(id)) return null;

  const info = {
    id,
    name: String(data.cha_name || clean).trim(),
    viewCount: toSafeInt(data.view_count),
    userCount: toSafeInt(data.user_count),
    desc: String(data.desc || '').trim().slice(0, 300),
    expiresAt: Date.now() + CHALLENGE_CACHE_TTL_MS,
  };
  if (challengeCache.size >= CHALLENGE_CACHE_MAX) {
    const oldest = challengeCache.keys().next().value;
    if (oldest) challengeCache.delete(oldest);
  }
  challengeCache.set(clean, info);
  return info;
}

const CODEC_CACHE_MAX = 400;
const CODEC_CACHE_TTL_MS = 60 * 60 * 1000;
const codecCache = new Map<string, { codec: TikTokStreamCodec; expiresAt: number }>();

async function annotateStreamCodecs(items: TikTokVideoItem[]): Promise<TikTokVideoItem[]> {
  if (items.length === 0) return items;
  await Promise.allSettled(
    items.map(async (item) => {
      if (item.isPhotoPost) {
        item.codec = 'audio';
        return;
      }
      const cached = codecCache.get(item.videoId);
      if (cached && Date.now() < cached.expiresAt) {
        item.codec = cached.codec;
        return;
      }
      if (!item.playUrl) return;
      const uParam = new URLSearchParams(item.playUrl.split('?')[1] || '').get('u') || '';
      if (!uParam || !isAllowedTikTokMediaUrl(uParam)) return;
      try {
        const probe = await fetch(uParam, {
          headers: {
            'User-Agent': TIKTOK_UA,
            Referer: 'https://www.tiktok.com/',
            Range: 'bytes=0-65535',
          },
          signal: AbortSignal.timeout(2500),
        });
        if (probe.ok || probe.status === 206) {
          const buf = new Uint8Array(await probe.arrayBuffer());
          const codec = sniffStreamCodecFromBytes(buf);
          item.codec = codec;
          if (codecCache.size >= CODEC_CACHE_MAX) {
            const oldest = codecCache.keys().next().value;
            if (oldest) codecCache.delete(oldest);
          }
          codecCache.set(item.videoId, { codec, expiresAt: Date.now() + CODEC_CACHE_TTL_MS });
        }
      } catch {
        // Leave codec as 'unknown' — client has automatic fallback on black-screen / error
      }
    })
  );
  return items;
}

export async function fetchTikTokFeed(
  category: TikTokFeedCategory = 'foryou',
  cursor = '0',
  region = 'US'
): Promise<TikTokFeedResponse> {
  const cleanRegion = /^[A-Z]{2}$/i.test(region) ? region.toUpperCase() : 'US';
  const cleanCursor = /^\d{0,18}$/.test(cursor.trim()) ? cursor.trim() || '0' : '0';

  if (category === 'foryou') {
    const cacheKey = cleanCursor === '0' ? `foryou:${cleanRegion}` : '';
    if (cacheKey) {
      const hit = feedCache.get(cacheKey);
      if (hit && Date.now() < hit.expiresAt) return hit.payload;
    }

    const data = await fetchTikWmJson<Array<Record<string, unknown>>>(
      `/feed/list?region=${encodeURIComponent(cleanRegion)}&count=18`
    );
    const seen = new Set<string>();
    const videos: TikTokVideoItem[] = [];
    for (const raw of Array.isArray(data) ? data : []) {
      const item = normalizeTikTokVideo(raw);
      if (item && !seen.has(item.videoId)) {
        seen.add(item.videoId);
        videos.push(item);
      }
    }

    await annotateStreamCodecs(videos);

    const payload: TikTokFeedResponse = {
      videos,
      cursor: String(Number(cleanCursor) + 1),
      hasMore: videos.length > 0,
      sourceLabel: 'For You',
    };
    if (cacheKey && videos.length > 0) setCachedFeed(cacheKey, payload);
    return payload;
  }

  const tag = TIKTOK_CATEGORY_TAGS[category];
  return fetchTikTokChallengePosts(tag, cleanCursor);
}

export async function fetchTikTokChallengePosts(
  slug: string,
  cursor = '0'
): Promise<TikTokFeedResponse> {
  const cleanSlug = sanitizeChallengeSlug(slug);
  if (!cleanSlug) {
    return { videos: [], cursor: '0', hasMore: false };
  }
  const cleanCursor = /^\d{0,18}$/.test(cursor.trim()) ? cursor.trim() || '0' : '0';
  const cacheKey = cleanCursor === '0' ? `tag:${cleanSlug}` : '';
  if (cacheKey) {
    const hit = feedCache.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) return hit.payload;
  }

  const info = await resolveChallengeInfo(cleanSlug);
  if (!info) {
    return { videos: [], cursor: '0', hasMore: false };
  }

  const data = await fetchTikWmJson<{
    videos?: Array<Record<string, unknown>>;
    cursor?: string | number;
    hasMore?: boolean;
  }>(
    `/challenge/posts?challenge_id=${encodeURIComponent(info.id)}&count=12&cursor=${encodeURIComponent(cleanCursor)}`
  );

  const seen = new Set<string>();
  const videos: TikTokVideoItem[] = [];
  for (const raw of Array.isArray(data.videos) ? data.videos : []) {
    const item = normalizeTikTokVideo(raw);
    if (item && !seen.has(item.videoId)) {
      seen.add(item.videoId);
      videos.push(item);
    }
  }

  await annotateStreamCodecs(videos);

  const payload: TikTokFeedResponse = {
    videos,
    cursor: String(data.cursor ?? cleanCursor),
    hasMore: Boolean(data.hasMore) && videos.length > 0,
    sourceLabel: `#${info.name}`,
    challenge: {
      id: info.id,
      name: info.name,
      viewCount: info.viewCount,
      userCount: info.userCount,
      desc: info.desc,
    },
  };
  if (cacheKey && videos.length > 0) setCachedFeed(cacheKey, payload);
  return payload;
}

export async function fetchTikTokVideo(urlOrId: string): Promise<TikTokVideoItem> {
  const trimmed = String(urlOrId || '').trim();
  let targetUrl = '';

  if (isValidTikTokId(trimmed)) {
    targetUrl = `https://www.tiktok.com/@tiktok/video/${trimmed}`;
  } else {
    const parsed = parseVideoLink(trimmed);
    if (!parsed || parsed.platform !== 'tiktok') {
      throw new Error('Invalid TikTok video URL or ID');
    }
    targetUrl = parsed.canonicalUrl;
  }

  const data = await fetchTikWmJson<Record<string, unknown>>(
    `/?url=${encodeURIComponent(targetUrl)}`,
    12000
  );
  const item = normalizeTikTokVideo(data);
  if (!item) {
    throw new Error('Could not parse TikTok video metadata');
  }
  await annotateStreamCodecs([item]);
  return item;
}

export async function fetchTikTokSearch(
  rawQuery: string,
  cursor = '0'
): Promise<TikTokFeedResponse> {
  const trimmed = String(rawQuery || '').trim().slice(0, 240);
  if (!trimmed) {
    return { videos: [], cursor: '0', hasMore: false };
  }

  // 1. Direct TikTok video URL or numeric ID
  if (isValidTikTokId(trimmed) || isAllowedTikTokVideoUrl(trimmed)) {
    const video = await fetchTikTokVideo(trimmed);
    return {
      videos: [video],
      cursor: '0',
      hasMore: false,
      sourceLabel: `@${video.author.uniqueId}`,
    };
  }

  // 2. Hashtag / topic search (try compact slug, combined words, then individual keywords)
  const candidates = buildChallengeCandidates(trimmed);
  for (const slug of candidates) {
    try {
      const result = await fetchTikTokChallengePosts(slug, cursor);
      if (result.videos.length > 0) {
        return result;
      }
    } catch {
      // Try next candidate slug
    }
  }

  return {
    videos: [],
    cursor: '0',
    hasMore: false,
    sourceLabel: `#${candidates[0] || trimmed}`,
  };
}

export async function fetchTikTokComments(
  urlOrId: string,
  cursor = '0'
): Promise<TikTokCommentsResponse> {
  const trimmed = String(urlOrId || '').trim();
  const cleanCursor = /^\d{0,18}$/.test(cursor.trim()) ? cursor.trim() || '0' : '0';
  let targetUrl = '';

  if (isValidTikTokId(trimmed)) {
    targetUrl = `https://www.tiktok.com/@tiktok/video/${trimmed}`;
  } else {
    const parsed = parseVideoLink(trimmed);
    if (!parsed || parsed.platform !== 'tiktok') {
      throw new Error('Invalid TikTok video URL or ID');
    }
    targetUrl = parsed.canonicalUrl;
  }

  const data = await fetchTikWmJson<{
    comments?: Array<Record<string, unknown>>;
    cursor?: string | number;
    hasMore?: boolean;
    total?: number;
  }>(
    `/comment/list?url=${encodeURIComponent(targetUrl)}&count=20&cursor=${encodeURIComponent(cleanCursor)}`,
    12000
  );

  const comments: TikTokCommentItem[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(data.comments) ? data.comments : []) {
    const c = normalizeTikTokComment(raw);
    if (c && !seen.has(c.commentId)) {
      seen.add(c.commentId);
      comments.push(c);
    }
  }

  return {
    comments,
    cursor: String(data.cursor ?? cleanCursor),
    hasMore: Boolean(data.hasMore) && comments.length > 0,
    total: toSafeInt(data.total),
  };
}

const PROFILE_CACHE_TTL_MS = 20 * 60 * 1000;
const PROFILE_CACHE_MAX = 100;
const profileCache = new Map<string, { payload: TikTokCreatorProfileResponse; expiresAt: number }>();

function setCachedProfile(key: string, payload: TikTokCreatorProfileResponse) {
  if (profileCache.size >= PROFILE_CACHE_MAX) {
    const oldest = profileCache.keys().next().value;
    if (oldest) profileCache.delete(oldest);
  }
  profileCache.set(key, { payload, expiresAt: Date.now() + PROFILE_CACHE_TTL_MS });
}

export function parseTikTokEmbedProfileHtml(
  html: string,
  fallbackHandle: string
): TikTokCreatorProfileResponse | null {
  const m = html.match(/<script[^>]+id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  let parsed: { source?: { data?: Record<string, Record<string, unknown>> } };
  try {
    parsed = JSON.parse(m[1]) as { source?: { data?: Record<string, Record<string, unknown>> } };
  } catch {
    return null;
  }
  const pages = Object.values(parsed.source?.data || {});
  const page = pages.find((p) => p && typeof p === 'object' && ('userInfo' in p || 'videoList' in p));
  if (!page) return null;

  const u = (page.userInfo && typeof page.userInfo === 'object'
    ? page.userInfo
    : {}) as Record<string, unknown>;
  const uniqueId = safeUniqueId(u.uniqueId || fallbackHandle);
  if (!uniqueId) return null;

  const followerCount = toSafeInt(u.followerCount);
  const followingCount = toSafeInt(u.followingCount);
  const heartCount = toSafeInt(u.heartCount || u.heart);
  const videoCount = toSafeInt(u.videoCount);

  const profile: TikTokCreatorProfile = {
    id: String(u.id || uniqueId).trim().slice(0, 40),
    uniqueId,
    nickname: String(u.nickname || uniqueId).trim().slice(0, 80) || uniqueId,
    avatar: buildTikTokImageProxyUrl(
      typeof u.avatarThumbUrl === 'string'
        ? u.avatarThumbUrl
        : typeof u.avatarLarger === 'string'
          ? u.avatarLarger
          : ''
    ),
    verified: Boolean(u.verified),
    signature: String(u.signature || '').trim().slice(0, 300),
    followerCount,
    followingCount,
    heartCount,
    videoCount,
    followersLabel: formatCompactCount(followerCount),
    followingLabel: formatCompactCount(followingCount),
    likesLabel: formatCompactCount(heartCount),
    videosLabel: formatCompactCount(videoCount),
    privateAccount: Boolean(u.privateAccount),
    profileUrl: `https://www.tiktok.com/@${encodeURIComponent(uniqueId)}`,
    embedProfileUrl: `https://www.tiktok.com/embed/@${encodeURIComponent(uniqueId)}?lang=en`,
  };

  const rawList = Array.isArray(page.videoList) ? page.videoList : [];
  const videos: TikTokProfileVideoStub[] = [];
  const seen = new Set<string>();
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const videoId = String(rec.id || '').trim();
    if (!isValidTikTokId(videoId) || seen.has(videoId)) continue;
    seen.add(videoId);
    const playCount = toSafeInt(rec.playCount);
    const authorUid = safeUniqueId(rec.authorUniqueId || uniqueId);
    videos.push({
      videoId,
      title: String(rec.desc || '').trim().slice(0, 400),
      cover: buildTikTokImageProxyUrl(
        typeof rec.coverUrl === 'string'
          ? rec.coverUrl
          : typeof rec.originCoverUrl === 'string'
            ? rec.originCoverUrl
            : ''
      ),
      playCount,
      viewsLabel: formatCompactCount(playCount),
      width: toSafeInt(rec.width),
      height: toSafeInt(rec.height),
      canonicalUrl: `https://www.tiktok.com/@${encodeURIComponent(authorUid)}/video/${videoId}`,
      authorUniqueId: authorUid,
    });
  }

  return { profile, videos, source: 'embed' };
}

export function parseTikTokUserPageHtml(
  html: string,
  fallbackHandle: string
): TikTokCreatorProfileResponse | null {
  const m = html.match(/<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  let parsed: { __DEFAULT_SCOPE__?: Record<string, Record<string, unknown>> };
  try {
    parsed = JSON.parse(m[1]) as { __DEFAULT_SCOPE__?: Record<string, Record<string, unknown>> };
  } catch {
    return null;
  }
  const detail = parsed.__DEFAULT_SCOPE__?.['webapp.user-detail'] as
    | { userInfo?: { user?: Record<string, unknown>; stats?: Record<string, unknown> } }
    | undefined;
  const u = detail?.userInfo?.user;
  if (!u || typeof u !== 'object') return null;
  const stats = detail?.userInfo?.stats || {};

  const uniqueId = safeUniqueId(u.uniqueId || fallbackHandle);
  const followerCount = toSafeInt(stats.followerCount);
  const followingCount = toSafeInt(stats.followingCount);
  const heartCount = toSafeInt(stats.heartCount || stats.heart);
  const videoCount = toSafeInt(stats.videoCount);

  return {
    profile: {
      id: String(u.id || uniqueId).trim().slice(0, 40),
      uniqueId,
      nickname: String(u.nickname || uniqueId).trim().slice(0, 80) || uniqueId,
      avatar: buildTikTokImageProxyUrl(
        typeof u.avatarMedium === 'string'
          ? u.avatarMedium
          : typeof u.avatarThumb === 'string'
            ? u.avatarThumb
            : ''
      ),
      verified: Boolean(u.verified),
      signature: String(u.signature || '').trim().slice(0, 300),
      followerCount,
      followingCount,
      heartCount,
      videoCount,
      followersLabel: formatCompactCount(followerCount),
      followingLabel: formatCompactCount(followingCount),
      likesLabel: formatCompactCount(heartCount),
      videosLabel: formatCompactCount(videoCount),
      privateAccount: Boolean(u.privateAccount),
      profileUrl: `https://www.tiktok.com/@${encodeURIComponent(uniqueId)}`,
      embedProfileUrl: `https://www.tiktok.com/embed/@${encodeURIComponent(uniqueId)}?lang=en`,
    },
    videos: [],
    source: 'page',
  };
}

export async function fetchTikTokCreatorProfile(
  rawHandle: string
): Promise<TikTokCreatorProfileResponse> {
  const handle = sanitizeTikTokHandle(rawHandle);
  if (!handle) {
    throw new Error('Invalid TikTok username');
  }
  const cacheKey = handle.toLowerCase();
  const cached = profileCache.get(cacheKey);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.payload;
  }

  let rateLimited = false;

  // 1. Try TikTok embed/@handle (includes real creator profile + latest 10 videos!)
  try {
    const embedRes = await fetch(
      `https://www.tiktok.com/embed/@${encodeURIComponent(handle)}?lang=en`,
      {
        headers: {
          'User-Agent': TIKTOK_UA,
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: AbortSignal.timeout(9000),
      }
    );
    if (embedRes.status === 429) {
      rateLimited = true;
    } else if (embedRes.ok) {
      const html = await embedRes.text();
      const parsed = parseTikTokEmbedProfileHtml(html, handle);
      if (parsed) {
        setCachedProfile(cacheKey, parsed);
        return parsed;
      }
    }
  } catch {
    // Fall through to profile page fallback
  }

  // 2. Fallback: fetch real creator metadata from https://www.tiktok.com/@handle
  const pageRes = await fetch(`https://www.tiktok.com/@${encodeURIComponent(handle)}`, {
    headers: {
      'User-Agent': TIKTOK_UA,
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(9000),
  });
  if (!pageRes.ok) {
    throw new Error(`Could not load @${handle}'s TikTok profile.`);
  }
  const pageHtml = await pageRes.text();
  const pageParsed = parseTikTokUserPageHtml(pageHtml, handle);
  if (!pageParsed) {
    throw new Error(`Creator @${handle} was not found.`);
  }
  const result: TikTokCreatorProfileResponse = {
    ...pageParsed,
    rateLimited,
  };
  setCachedProfile(cacheKey, result);
  return result;
}
