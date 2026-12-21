import { encodeProxyTargetPath } from '../utils/proxyPathCodec.ts';

const YOUTUBE_CLIENT = {
  clientName: 'WEB',
  clientVersion: '2.20250101.00.00',
  hl: 'en',
  gl: 'US',
};

const YOUTUBE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const ALLOWED_YT_IMAGE_HOSTS = new Set([
  'i.ytimg.com',
  'i9.ytimg.com',
  's.ytimg.com',
  'yt3.ggpht.com',
  'yt4.ggpht.com',
  'yt3.googleusercontent.com',
  'lh3.googleusercontent.com',
]);

export type YouTubeFeedCategory =
  | 'all'
  | 'gaming'
  | 'music'
  | 'live'
  | 'sports'
  | 'tech'
  | 'news'
  | 'shorts';

export type YouTubeSearchFilter = 'all' | 'videos' | 'shorts' | 'live' | 'channels' | 'recent';

export interface YouTubeVideoItem {
  videoId: string;
  title: string;
  channelName: string;
  channelId: string;
  channelAvatar: string;
  thumbnail: string;
  duration: string;
  views: string;
  published: string;
  isLive: boolean;
  isShort: boolean;
  verified: boolean;
  descriptionSnippet?: string;
}

export interface YouTubeChannelItem {
  channelId: string;
  title: string;
  handle: string;
  avatar: string;
  subscriberCount: string;
  description: string;
  verified: boolean;
}

export interface YouTubeCommentItem {
  commentId: string;
  author: string;
  authorChannelId: string;
  authorAvatar: string;
  text: string;
  published: string;
  likes: string;
  replyCount: number;
  isCreator: boolean;
}

export interface YouTubeWatchPayload {
  videoId: string;
  title: string;
  views: string;
  publishDate: string;
  likes: string;
  description: string;
  isLive: boolean;
  channel: {
    channelId: string;
    name: string;
    avatar: string;
    subscribers: string;
    verified: boolean;
  };
  related: YouTubeVideoItem[];
  commentsToken: string | null;
  relatedToken: string | null;
}

export interface YouTubeChannelPayload {
  channelId: string;
  name: string;
  handle: string;
  avatar: string;
  banner: string;
  subscribers: string;
  videoCount: string;
  description: string;
  verified: boolean;
  videos: YouTubeVideoItem[];
  continuation: string | null;
}

const CATEGORY_BROWSE_IDS: Record<Exclude<YouTubeFeedCategory, 'all' | 'shorts'>, string> = {
  gaming: 'UCOpNcN46UbXVtpKMrmU4Abg',
  music: 'UC-9-kyTW8ZkZNDHQJ6FgpwQ',
  live: 'UC4R8DWoMoI7CAwX8_LjQHig',
  sports: 'UCEgdi0XIXXZ-qJOFPf4JSKw',
  tech: 'UCtFRv9O2AHqOZjjynzrv-xg',
  news: 'UCYfdidRxbB8Qhf0Nx7ioOYw',
};

const SEARCH_SP_PARAMS: Record<YouTubeSearchFilter, string | undefined> = {
  all: undefined,
  videos: 'EgIQAQ==',
  shorts: 'EgIYAQ==',
  live: 'EgJAAQ==',
  channels: 'EgIQAg==',
  recent: 'CAI=',
};

export function isAllowedYouTubeImageUrl(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_YT_IMAGE_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function normalizeYouTubeImageUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (!isAllowedYouTubeImageUrl(normalized)) return null;
  return normalized;
}

export function toYouTubeImgProxyUrl(rawUrl?: string | null, fallbackVideoId?: string): string {
  const clean = normalizeYouTubeImageUrl(rawUrl);
  if (clean) return `/api/youtube/img/p/${encodeProxyTargetPath(clean)}`;
  if (fallbackVideoId && /^[a-zA-Z0-9_-]{6,20}$/.test(fallbackVideoId)) {
    return `/api/youtube/img/p/${encodeProxyTargetPath(`https://i.ytimg.com/vi/${fallbackVideoId}/hqdefault.jpg`)}`;
  }
  return '';
}

export function isValidYouTubeId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{6,20}$/.test(id.trim());
}

export function isValidChannelId(id: string): boolean {
  return /^UC[a-zA-Z0-9_-]{20,30}$/.test(id.trim());
}

function readText(node: unknown): string {
  if (!node || typeof node !== 'object') return '';
  const obj = node as Record<string, unknown>;
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (typeof obj.content === 'string') return obj.content;
  if (Array.isArray(obj.runs)) {
    return obj.runs
      .map((r) => (r && typeof r === 'object' && typeof (r as { text?: unknown }).text === 'string'
        ? (r as { text: string }).text
        : ''))
      .join('');
  }
  return '';
}

function extractBestThumbUrl(thumbs: unknown, videoId?: string): string {
  const list = Array.isArray(thumbs)
    ? thumbs
    : thumbs && typeof thumbs === 'object' && Array.isArray((thumbs as { thumbnails?: unknown[] }).thumbnails)
      ? (thumbs as { thumbnails: unknown[] }).thumbnails
      : thumbs && typeof thumbs === 'object' && Array.isArray((thumbs as { sources?: unknown[] }).sources)
        ? (thumbs as { sources: unknown[] }).sources
        : [];

  let chosen = '';
  let bestScore = -1;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { url?: unknown; width?: unknown };
    if (typeof rec.url !== 'string') continue;
    const w = typeof rec.width === 'number' ? rec.width : 0;
    const score = w > 0 && w <= 720 ? w : w > 720 ? 500 : 100;
    if (score > bestScore) {
      bestScore = score;
      chosen = rec.url;
    }
  }
  return toYouTubeImgProxyUrl(chosen, videoId);
}

function hasVerifiedBadge(badges: unknown): boolean {
  if (!Array.isArray(badges)) return false;
  for (const b of badges) {
    if (!b || typeof b !== 'object') continue;
    const style = (b as { metadataBadgeRenderer?: { style?: string; tooltip?: string } }).metadataBadgeRenderer;
    if (style?.style?.includes('VERIFIED') || style?.tooltip?.toLowerCase().includes('verified')) {
      return true;
    }
  }
  return false;
}

function parseClassicVideoRenderer(raw: Record<string, unknown>, fallbackChannel?: { name: string; id: string; avatar: string }): YouTubeVideoItem | null {
  const videoId = typeof raw.videoId === 'string' ? raw.videoId.trim() : '';
  if (!isValidYouTubeId(videoId)) return null;

  const title = readText(raw.title).trim();
  if (!title) return null;

  const ownerRuns =
    ((raw.ownerText || raw.longBylineText || raw.shortBylineText) as { runs?: Array<{ text?: string; navigationEndpoint?: { browseEndpoint?: { browseId?: string } } }> })?.runs || [];
  const channelName =
    ownerRuns.map((r) => r.text || '').join('').trim() ||
    readText(raw.ownerText || raw.longBylineText || raw.shortBylineText).trim() ||
    fallbackChannel?.name ||
    'YouTube';
  const channelId =
    ownerRuns.find((r) => r.navigationEndpoint?.browseEndpoint?.browseId)?.navigationEndpoint?.browseEndpoint?.browseId ||
    fallbackChannel?.id ||
    '';

  let duration = readText(raw.lengthText).trim();
  const overlays = Array.isArray(raw.thumbnailOverlays) ? raw.thumbnailOverlays : [];
  let isShort = false;
  let isLive = false;

  for (const ov of overlays) {
    if (!ov || typeof ov !== 'object') continue;
    const timeStatus = (ov as { thumbnailOverlayTimeStatusRenderer?: { style?: string; text?: unknown } }).thumbnailOverlayTimeStatusRenderer;
    if (timeStatus) {
      const style = String(timeStatus.style || '');
      const t = readText(timeStatus.text).trim();
      if (!duration && t) duration = t;
      if (style === 'LIVE' || t.toUpperCase() === 'LIVE') isLive = true;
      if (style === 'SHORTS' || t.toUpperCase() === 'SHORTS') isShort = true;
    }
  }

  const badges = Array.isArray(raw.badges) ? raw.badges : [];
  for (const b of badges) {
    const label = String((b as { metadataBadgeRenderer?: { style?: string; label?: string } })?.metadataBadgeRenderer?.label || '').toUpperCase();
    const style = String((b as { metadataBadgeRenderer?: { style?: string } })?.metadataBadgeRenderer?.style || '');
    if (style.includes('LIVE') || label === 'LIVE') isLive = true;
  }

  if (duration.toUpperCase() === 'LIVE') isLive = true;
  const views = readText(raw.shortViewCountText || raw.viewCountText).trim();
  const published = readText(raw.publishedTimeText).trim();

  const channelThumbSources =
    (raw.channelThumbnailSupportedRenderers as { channelThumbnailWithLinkRenderer?: { thumbnail?: unknown } })?.channelThumbnailWithLinkRenderer?.thumbnail ||
    (raw.avatar as { decoratedAvatarViewModel?: { avatar?: { avatarViewModel?: { image?: unknown } } } })?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image;
  const channelAvatar = extractBestThumbUrl(channelThumbSources) || fallbackChannel?.avatar || '';

  const snippet = Array.isArray(raw.detailedMetadataSnippets)
    ? readText((raw.detailedMetadataSnippets[0] as { snippetText?: unknown })?.snippetText).trim()
    : readText(raw.descriptionSnippet).trim();

  return {
    videoId,
    title,
    channelName,
    channelId,
    channelAvatar,
    thumbnail: extractBestThumbUrl(raw.thumbnail, videoId),
    duration: isLive ? 'LIVE' : duration || (isShort ? 'SHORTS' : ''),
    views,
    published,
    isLive,
    isShort,
    verified: hasVerifiedBadge(raw.ownerBadges),
    descriptionSnippet: snippet || undefined,
  };
}

function parseLockupViewModel(raw: Record<string, unknown>, fallbackChannel?: { name: string; id: string; avatar: string }): YouTubeVideoItem | null {
  const videoId = typeof raw.contentId === 'string' ? raw.contentId.trim() : '';
  const contentType = String(raw.contentType || '');
  if (!isValidYouTubeId(videoId)) return null;
  if (contentType && !contentType.includes('VIDEO') && !contentType.includes('SHORT')) {
    return null;
  }

  const metaRoot = (raw.metadata as { lockupMetadataViewModel?: Record<string, unknown> })?.lockupMetadataViewModel;
  const title = readText(metaRoot?.title).trim();
  if (!title) return null;

  const thumbVm = (raw.contentImage as { thumbnailViewModel?: Record<string, unknown> })?.thumbnailViewModel;
  const thumbnail = extractBestThumbUrl(thumbVm?.image, videoId);

  let duration = '';
  let isLive = false;
  let isShort = contentType.includes('SHORT');
  const overlays = Array.isArray(thumbVm?.overlays) ? thumbVm.overlays : [];
  for (const ov of overlays) {
    const badges = (ov as { thumbnailBottomOverlayViewModel?: { badges?: Array<{ thumbnailBadgeViewModel?: { text?: string; badgeStyle?: string } }> } })
      ?.thumbnailBottomOverlayViewModel?.badges;
    if (Array.isArray(badges)) {
      for (const b of badges) {
        const bvm = b?.thumbnailBadgeViewModel;
        if (!bvm) continue;
        if (bvm.text) duration = bvm.text.trim();
        if (bvm.badgeStyle?.includes('LIVE') || duration.toUpperCase() === 'LIVE') isLive = true;
        if (bvm.badgeStyle?.includes('SHORTS') || duration.toUpperCase() === 'SHORTS') isShort = true;
      }
    }
  }

  const avatarVm = (metaRoot?.image as { decoratedAvatarViewModel?: Record<string, unknown> })?.decoratedAvatarViewModel;
  const avatarImage = (avatarVm?.avatar as { avatarViewModel?: { image?: unknown } })?.avatarViewModel?.image;
  const channelAvatar = extractBestThumbUrl(avatarImage) || fallbackChannel?.avatar || '';
  const channelIdFromAvatar =
    (
      avatarVm?.rendererContext as {
        commandContext?: { onTap?: { innertubeCommand?: { browseEndpoint?: { browseId?: string } } } };
      }
    )?.commandContext?.onTap?.innertubeCommand?.browseEndpoint?.browseId ||
    fallbackChannel?.id ||
    '';

  const rows =
    ((metaRoot?.metadata as { contentMetadataViewModel?: { metadataRows?: Array<{ metadataParts?: Array<{ text?: { content?: string } }> }> } })
      ?.contentMetadataViewModel?.metadataRows) || [];

  const rowStrings: string[] = [];
  for (const r of rows) {
    const parts = Array.isArray(r?.metadataParts) ? r.metadataParts : [];
    for (const p of parts) {
      const txt = p?.text?.content?.trim();
      if (txt) rowStrings.push(txt);
    }
  }

  const channelName = rowStrings[0] || fallbackChannel?.name || 'YouTube';
  const views = rowStrings.find((s) => /view|watching/i.test(s)) || rowStrings[1] || '';
  const published = rowStrings.find((s) => /ago|streamed|premiered/i.test(s)) || rowStrings[2] || '';
  if (rowStrings.some((s) => /\bwatching\b/i.test(s))) isLive = true;

  return {
    videoId,
    title,
    channelName,
    channelId: channelIdFromAvatar,
    channelAvatar,
    thumbnail,
    duration: isLive ? 'LIVE' : duration,
    views,
    published,
    isLive,
    isShort,
    verified: false,
  };
}

function parseShortsViewModel(raw: Record<string, unknown>): YouTubeVideoItem | null {
  const onTap = (
    raw.onTap as { innertubeCommand?: { reelWatchEndpoint?: { videoId?: string } } }
  )?.innertubeCommand?.reelWatchEndpoint;
  const videoId =
    (typeof raw.videoId === 'string' ? raw.videoId : '') ||
    (typeof onTap?.videoId === 'string' ? onTap.videoId : '');
  if (!isValidYouTubeId(videoId)) return null;

  const overlay = raw.overlayMetadata as { primaryText?: unknown; secondaryText?: unknown } | undefined;
  const title = readText(overlay?.primaryText || raw.headline).trim() || 'YouTube Short';
  const views = readText(overlay?.secondaryText || raw.viewCountText).trim();
  const thumbnail = extractBestThumbUrl(
    (raw.thumbnail as { sources?: unknown })?.sources ? raw.thumbnail : raw.thumbnailViewModel ? (raw.thumbnailViewModel as { image?: unknown }).image : raw.thumbnail,
    videoId
  );

  return {
    videoId,
    title,
    channelName: 'YouTube Shorts',
    channelId: '',
    channelAvatar: '',
    thumbnail,
    duration: 'SHORTS',
    views,
    published: '',
    isLive: false,
    isShort: true,
    verified: false,
  };
}

function parseChannelRenderer(raw: Record<string, unknown>): YouTubeChannelItem | null {
  const channelId = typeof raw.channelId === 'string' ? raw.channelId.trim() : '';
  const title = readText(raw.title).trim();
  if (!channelId || !title) return null;

  const handleRaw = readText(raw.subscriberCountText).trim();
  const videoCountRaw = readText(raw.videoCountText).trim();
  // On newer search responses subscriberCountText holds "@handle" and videoCountText holds "12.3M subscribers"
  const handle = handleRaw.startsWith('@') ? handleRaw : '';
  const subscriberCount = handleRaw.startsWith('@') ? videoCountRaw : handleRaw || videoCountRaw;

  return {
    channelId,
    title,
    handle,
    avatar: extractBestThumbUrl(raw.thumbnail),
    subscriberCount,
    description: readText(raw.descriptionSnippet).trim(),
    verified: hasVerifiedBadge(raw.ownerBadges),
  };
}

export function collectYouTubeItems(
  root: unknown,
  fallbackChannel?: { name: string; id: string; avatar: string }
): {
  videos: YouTubeVideoItem[];
  channels: YouTubeChannelItem[];
  continuation: string | null;
} {
  const videos: YouTubeVideoItem[] = [];
  const channels: YouTubeChannelItem[] = [];
  const seenVideos = new Set<string>();
  const seenChannels = new Set<string>();
  let continuation: string | null = null;

  const stack: Array<{ node: unknown; depth: number }> = [{ node: root, depth: 0 }];
  while (stack.length > 0) {
    const { node, depth } = stack.pop()!;
    if (!node || typeof node !== 'object' || depth > 28) continue;

    if (Array.isArray(node)) {
      for (let i = node.length - 1; i >= 0; i--) {
        stack.push({ node: node[i], depth: depth + 1 });
      }
      continue;
    }

    const obj = node as Record<string, unknown>;

    if (obj.videoRenderer && typeof obj.videoRenderer === 'object') {
      const parsed = parseClassicVideoRenderer(obj.videoRenderer as Record<string, unknown>, fallbackChannel);
      if (parsed && !seenVideos.has(parsed.videoId)) {
        seenVideos.add(parsed.videoId);
        videos.push(parsed);
      }
      continue;
    }

    if (obj.gridVideoRenderer && typeof obj.gridVideoRenderer === 'object') {
      const parsed = parseClassicVideoRenderer(obj.gridVideoRenderer as Record<string, unknown>, fallbackChannel);
      if (parsed && !seenVideos.has(parsed.videoId)) {
        seenVideos.add(parsed.videoId);
        videos.push(parsed);
      }
      continue;
    }

    if (obj.compactVideoRenderer && typeof obj.compactVideoRenderer === 'object') {
      const parsed = parseClassicVideoRenderer(obj.compactVideoRenderer as Record<string, unknown>, fallbackChannel);
      if (parsed && !seenVideos.has(parsed.videoId)) {
        seenVideos.add(parsed.videoId);
        videos.push(parsed);
      }
      continue;
    }

    if (obj.lockupViewModel && typeof obj.lockupViewModel === 'object') {
      const parsed = parseLockupViewModel(obj.lockupViewModel as Record<string, unknown>, fallbackChannel);
      if (parsed && !seenVideos.has(parsed.videoId)) {
        seenVideos.add(parsed.videoId);
        videos.push(parsed);
      }
      continue;
    }

    if (obj.shortsLockupViewModel && typeof obj.shortsLockupViewModel === 'object') {
      const parsed = parseShortsViewModel(obj.shortsLockupViewModel as Record<string, unknown>);
      if (parsed && !seenVideos.has(parsed.videoId)) {
        seenVideos.add(parsed.videoId);
        videos.push(parsed);
      }
      continue;
    }

    if (obj.reelItemRenderer && typeof obj.reelItemRenderer === 'object') {
      const parsed = parseShortsViewModel(obj.reelItemRenderer as Record<string, unknown>);
      if (parsed && !seenVideos.has(parsed.videoId)) {
        seenVideos.add(parsed.videoId);
        videos.push(parsed);
      }
      continue;
    }

    if (obj.channelRenderer && typeof obj.channelRenderer === 'object') {
      const parsed = parseChannelRenderer(obj.channelRenderer as Record<string, unknown>);
      if (parsed && !seenChannels.has(parsed.channelId)) {
        seenChannels.add(parsed.channelId);
        channels.push(parsed);
      }
      continue;
    }

    if (obj.continuationItemRenderer && typeof obj.continuationItemRenderer === 'object' && !continuation) {
      const cmd = (obj.continuationItemRenderer as { continuationEndpoint?: { continuationCommand?: { token?: string } } })
        ?.continuationEndpoint?.continuationCommand?.token;
      if (typeof cmd === 'string' && cmd.length > 8) {
        continuation = cmd;
      }
    }

    const keys = Object.keys(obj);
    for (let i = keys.length - 1; i >= 0; i--) {
      const k = keys[i];
      if (k === 'responseContext' || k === 'trackingParams' || k === 'topbar') continue;
      stack.push({ node: obj[k], depth: depth + 1 });
    }
  }

  return { videos, channels, continuation };
}

async function postInnerTube(endpoint: 'search' | 'browse' | 'next', payload: Record<string, unknown>) {
  const res = await fetch(`https://www.youtube.com/youtubei/v1/${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': YOUTUBE_UA,
      'Accept-Language': 'en-US,en;q=0.9',
    },
    body: JSON.stringify({
      context: { client: YOUTUBE_CLIENT },
      ...payload,
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`YouTube API returned HTTP ${res.status}`);
  }
  return (await res.json()) as Record<string, unknown>;
}

const feedCache = new Map<string, { data: { videos: YouTubeVideoItem[]; continuation: string | null }; expiresAt: number }>();

export async function fetchYouTubeFeed(
  category: YouTubeFeedCategory,
  continuation?: string
): Promise<{ videos: YouTubeVideoItem[]; continuation: string | null }> {
  const cacheKey = continuation ? '' : `feed:${category}`;
  if (cacheKey) {
    const hit = feedCache.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) {
      return hit.data;
    }
  }

  if (continuation) {
    const data = await postInnerTube(category === 'shorts' ? 'search' : 'browse', { continuation });
    const parsed = collectYouTubeItems(
      data.onResponseReceivedCommands ||
        data.onResponseReceivedActions ||
        data.onResponseReceivedEndpoints ||
        data
    );
    return {
      videos: category === 'shorts' ? parsed.videos.map((v) => ({ ...v, isShort: true })) : parsed.videos,
      continuation: parsed.continuation,
    };
  }

  if (category === 'shorts') {
    const data = await postInnerTube('search', { query: '#shorts', params: SEARCH_SP_PARAMS.shorts });
    const parsed = collectYouTubeItems(data.contents);
    const out = { videos: parsed.videos.map((v) => ({ ...v, isShort: true })), continuation: parsed.continuation };
    feedCache.set(cacheKey, { data: out, expiresAt: Date.now() + 120_000 });
    return out;
  }

  if (category === 'all') {
    const hubs: Array<Exclude<YouTubeFeedCategory, 'all' | 'shorts'>> = ['gaming', 'music', 'tech', 'sports', 'news'];
    const settled = await Promise.allSettled(
      hubs.map((hub) => postInnerTube('browse', { browseId: CATEGORY_BROWSE_IDS[hub] }))
    );
    const buckets: YouTubeVideoItem[][] = [];
    for (const r of settled) {
      if (r.status === 'fulfilled') {
        const parsed = collectYouTubeItems(r.value.contents);
        if (parsed.videos.length > 0) buckets.push(parsed.videos);
      }
    }
    const merged: YouTubeVideoItem[] = [];
    const seen = new Set<string>();
    const maxLen = buckets.reduce((m, b) => Math.max(m, b.length), 0);
    for (let i = 0; i < maxLen && merged.length < 48; i++) {
      for (const b of buckets) {
        const item = b[i];
        if (item && !seen.has(item.videoId)) {
          seen.add(item.videoId);
          merged.push(item);
        }
      }
    }
    const out = { videos: merged, continuation: null };
    if (merged.length > 0) {
      feedCache.set(cacheKey, { data: out, expiresAt: Date.now() + 120_000 });
    }
    return out;
  }

  const browseId = CATEGORY_BROWSE_IDS[category];
  const data = await postInnerTube('browse', { browseId });
  const parsed = collectYouTubeItems(data.contents);
  const out = { videos: parsed.videos, continuation: parsed.continuation };
  if (out.videos.length > 0) {
    feedCache.set(cacheKey, { data: out, expiresAt: Date.now() + 120_000 });
  }
  return out;
}

export async function fetchYouTubeSearch(
  query: string,
  filter: YouTubeSearchFilter = 'all',
  continuation?: string
): Promise<{
  videos: YouTubeVideoItem[];
  channels: YouTubeChannelItem[];
  continuation: string | null;
}> {
  const cleanQuery = query.trim().slice(0, 160);
  if (!cleanQuery && !continuation) {
    return { videos: [], channels: [], continuation: null };
  }

  const payload: Record<string, unknown> = continuation
    ? { continuation }
    : {
        query: cleanQuery,
        ...(SEARCH_SP_PARAMS[filter] ? { params: SEARCH_SP_PARAMS[filter] } : {}),
      };

  const data = await postInnerTube('search', payload);
  const target = continuation
    ? data.onResponseReceivedCommands || data
    : data.contents;
  const parsed = collectYouTubeItems(target);

  return {
    videos: parsed.videos.map((v) =>
      filter === 'shorts' ? { ...v, isShort: true } : v
    ),
    channels: parsed.channels,
    continuation: parsed.continuation,
  };
}

export async function fetchYouTubeSuggestions(query: string): Promise<string[]> {
  const q = query.trim().slice(0, 100);
  if (!q) return [];
  const res = await fetch(
    `https://suggestqueries-clients6.youtube.com/complete/search?client=youtube&ds=yt&q=${encodeURIComponent(q)}`,
    {
      headers: { 'User-Agent': YOUTUBE_UA },
      signal: AbortSignal.timeout(4000),
    }
  );
  if (!res.ok) return [];
  const text = await res.text();
  const start = text.indexOf('(');
  const end = text.lastIndexOf(')');
  if (start === -1 || end <= start) return [];
  try {
    const arr = JSON.parse(text.slice(start + 1, end)) as unknown[];
    const rows = Array.isArray(arr[1]) ? arr[1] : [];
    const out: string[] = [];
    for (const row of rows) {
      if (Array.isArray(row) && typeof row[0] === 'string') {
        out.push(row[0]);
      }
      if (out.length >= 8) break;
    }
    return out;
  } catch {
    return [];
  }
}

export async function fetchYouTubeWatch(videoId: string): Promise<YouTubeWatchPayload> {
  if (!isValidYouTubeId(videoId)) {
    throw new Error('Invalid YouTube video ID');
  }
  const data = await postInnerTube('next', { videoId });
  const twoCol = data.contents as {
    twoColumnWatchNextResults?: {
      results?: { results?: { contents?: Array<Record<string, unknown>> } };
      secondaryResults?: { secondaryResults?: { results?: unknown[] } };
    };
  };

  const primary = twoCol?.twoColumnWatchNextResults?.results?.results?.contents || [];
  const secondary = twoCol?.twoColumnWatchNextResults?.secondaryResults?.secondaryResults?.results || [];

  const primaryInfo = primary.find((x) => x.videoPrimaryInfoRenderer)?.videoPrimaryInfoRenderer as Record<string, unknown> | undefined;
  const secondaryInfo = primary.find((x) => x.videoSecondaryInfoRenderer)?.videoSecondaryInfoRenderer as Record<string, unknown> | undefined;

  const title = readText(primaryInfo?.title).trim() || `YouTube Video (${videoId})`;
  const viewRenderer = (primaryInfo?.viewCount as { videoViewCountRenderer?: Record<string, unknown> })?.videoViewCountRenderer;
  const views = readText(viewRenderer?.viewCount || viewRenderer?.shortViewCount).trim();
  const isLive = Boolean(viewRenderer?.isLive);
  const publishDate = readText(primaryInfo?.dateText || primaryInfo?.relativeDateText).trim();

  let likes = '';
  const topButtons =
    ((primaryInfo?.videoActions as { menuRenderer?: { topLevelButtons?: Array<Record<string, unknown>> } })?.menuRenderer?.topLevelButtons) || [];
  for (const btn of topButtons) {
    const seg = btn.segmentedLikeDislikeButtonViewModel as {
      likeButtonViewModel?: { likeButtonViewModel?: { toggleButtonViewModel?: { toggleButtonViewModel?: { defaultButtonViewModel?: { buttonViewModel?: { title?: string } } } } } };
    } | undefined;
    const likeText =
      seg?.likeButtonViewModel?.likeButtonViewModel?.toggleButtonViewModel?.toggleButtonViewModel?.defaultButtonViewModel?.buttonViewModel?.title;
    if (typeof likeText === 'string' && likeText.trim()) {
      likes = likeText.trim();
      break;
    }
  }

  const owner = (secondaryInfo?.owner as { videoOwnerRenderer?: Record<string, unknown> })?.videoOwnerRenderer;
  const ownerRuns = ((owner?.title as { runs?: Array<{ text?: string; navigationEndpoint?: { browseEndpoint?: { browseId?: string } } }> })?.runs) || [];
  const channelName = ownerRuns.map((r) => r.text || '').join('').trim() || 'YouTube Channel';
  const channelId =
    ownerRuns.find((r) => r.navigationEndpoint?.browseEndpoint?.browseId)?.navigationEndpoint?.browseEndpoint?.browseId ||
    ((owner?.navigationEndpoint as { browseEndpoint?: { browseId?: string } })?.browseEndpoint?.browseId) ||
    '';
  const channelAvatar = extractBestThumbUrl(owner?.thumbnail);
  const subscribers = readText(owner?.subscriberCountText).trim();
  const verified = hasVerifiedBadge(owner?.badges);
  const description = readText(secondaryInfo?.attributedDescription || secondaryInfo?.description).trim();

  const commentSec = primary.find(
    (x) => (x.itemSectionRenderer as { sectionIdentifier?: string } | undefined)?.sectionIdentifier === 'comment-item-section'
  )?.itemSectionRenderer as { contents?: Array<{ continuationItemRenderer?: { continuationEndpoint?: { continuationCommand?: { token?: string } } } }> } | undefined;
  const commentsToken =
    commentSec?.contents?.[0]?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token || null;

  const relatedParsed = collectYouTubeItems(secondary);

  return {
    videoId,
    title,
    views,
    publishDate,
    likes,
    description,
    isLive,
    channel: {
      channelId,
      name: channelName,
      avatar: channelAvatar,
      subscribers,
      verified,
    },
    related: relatedParsed.videos,
    commentsToken,
    relatedToken: relatedParsed.continuation,
  };
}

export function parseCommentsResponse(data: Record<string, unknown>): {
  comments: YouTubeCommentItem[];
  continuation: string | null;
} {
  const comments: YouTubeCommentItem[] = [];
  const mutations =
    ((data.frameworkUpdates as { entityBatchUpdate?: { mutations?: Array<Record<string, unknown>> } })?.entityBatchUpdate?.mutations) || [];

  const toolbarByKey = new Map<string, { likes: string; replyCount: number }>();
  for (const m of mutations) {
    const payload = m.payload as Record<string, unknown> | undefined;
    const tb = payload?.engagementToolbarStateEntityPayload as {
      key?: string;
    } | undefined;
    if (tb?.key) {
      toolbarByKey.set(tb.key, { likes: '', replyCount: 0 });
    }
    const surface = payload?.commentSurfaceEntityPayload as {
      key?: string;
      likeCountLiked?: string;
      likeCountNotliked?: string;
    } | undefined;
    if (surface?.key) {
      toolbarByKey.set(surface.key, {
        likes: surface.likeCountNotliked || '',
        replyCount: 0,
      });
    }
  }

  for (const m of mutations) {
    const c = (m.payload as { commentEntityPayload?: Record<string, unknown> } | undefined)?.commentEntityPayload;
    if (!c) continue;
    const props = (c.properties || {}) as Record<string, unknown>;
    const author = (c.author || {}) as Record<string, unknown>;
    const toolbar = (c.toolbar || {}) as Record<string, unknown>;
    const commentId = String(props.commentId || c.key || '');
    const text = readText(props.content).trim();
    if (!commentId || !text) continue;

    const likes =
      typeof toolbar.likeCountNotliked === 'string' && toolbar.likeCountNotliked.trim()
        ? toolbar.likeCountNotliked.trim()
        : typeof toolbar.likeCountA11y === 'string'
          ? toolbar.likeCountA11y.replace(/\D+/g, '')
          : '';
    const replyText = typeof toolbar.replyCount === 'string' ? toolbar.replyCount : '';
    const replyCount = Number.parseInt(replyText.replace(/\D+/g, ''), 10) || 0;

    comments.push({
      commentId,
      author: String(author.displayName || 'Viewer'),
      authorChannelId: String(author.channelId || ''),
      authorAvatar: toYouTubeImgProxyUrl(String(author.avatarThumbnailUrl || '')),
      text,
      published: String(props.publishedTime || ''),
      likes,
      replyCount,
      isCreator: Boolean(author.isCreator),
    });
  }

  let continuation: string | null = null;
  const endpoints =
    (data.onResponseReceivedEndpoints as Array<{
      appendContinuationItemsAction?: { continuationItems?: unknown[] };
      reloadContinuationItemsCommand?: { continuationItems?: unknown[] };
    }>) || [];
  for (const ep of endpoints) {
    const items = ep.appendContinuationItemsAction?.continuationItems || ep.reloadContinuationItemsCommand?.continuationItems || [];
    for (const item of items) {
      const token = (item as { continuationItemRenderer?: { continuationEndpoint?: { continuationCommand?: { token?: string } } } })
        ?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
      if (typeof token === 'string' && token.length > 8) {
        continuation = token;
        break;
      }
    }
  }

  return { comments, continuation };
}

export async function fetchYouTubeComments(token: string): Promise<{
  comments: YouTubeCommentItem[];
  continuation: string | null;
}> {
  if (!token || token.length > 1024) {
    return { comments: [], continuation: null };
  }
  const data = await postInnerTube('next', { continuation: token });
  return parseCommentsResponse(data);
}

export async function resolveChannelBrowseId(idOrHandle: string): Promise<string | null> {
  const trimmed = idOrHandle.trim();
  if (isValidChannelId(trimmed)) return trimmed;
  const cleanHandle = trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
  if (!/^@[a-zA-Z0-9._-]{2,50}$/.test(cleanHandle)) return null;

  const res = await fetch(`https://www.youtube.com/${encodeURIComponent(cleanHandle)}`, {
    headers: { 'User-Agent': YOUTUBE_UA, 'Accept-Language': 'en-US,en;q=0.9' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return null;
  const html = await res.text();
  const match =
    html.match(/"browseId":"(UC[a-zA-Z0-9_-]{20,30})"/) ||
    html.match(/channel_id=(UC[a-zA-Z0-9_-]{20,30})/);
  return match ? match[1] : null;
}

export async function fetchYouTubeChannel(
  idOrHandle: string,
  continuation?: string
): Promise<YouTubeChannelPayload> {
  const browseId = await resolveChannelBrowseId(idOrHandle);
  if (!browseId) {
    throw new Error('Channel not found');
  }

  if (continuation) {
    const data = await postInnerTube('browse', { continuation });
    const parsed = collectYouTubeItems(data.onResponseReceivedActions || data);
    return {
      channelId: browseId,
      name: '',
      handle: '',
      avatar: '',
      banner: '',
      subscribers: '',
      videoCount: '',
      description: '',
      verified: false,
      videos: parsed.videos,
      continuation: parsed.continuation,
    };
  }

  // Videos tab params ("EgZ2aWRlb3PyBgQKAjoA") loads the channel's Videos grid directly
  const data = await postInnerTube('browse', {
    browseId,
    params: 'EgZ2aWRlb3PyBgQKAjoA',
  });

  const header = data.header as Record<string, unknown> | undefined;
  const c4 = header?.c4TabbedHeaderRenderer as Record<string, unknown> | undefined;
  const pageHeader = (header?.pageHeaderRenderer as { content?: { pageHeaderViewModel?: Record<string, unknown> } })?.content?.pageHeaderViewModel;

  let name = String(c4?.title || '');
  let handle = '';
  let avatar = extractBestThumbUrl(c4?.avatar);
  let banner = extractBestThumbUrl(c4?.banner);
  let subscribers = readText(c4?.subscriberCountText);
  let videoCount = readText(c4?.videosCountText);
  let description = '';
  const verified = hasVerifiedBadge(c4?.badges);

  if (pageHeader) {
    const titleText = readText((pageHeader.title as { dynamicTextViewModel?: { text?: unknown } })?.dynamicTextViewModel?.text);
    if (titleText) name = titleText;
    const avatarSources =
      (pageHeader.image as { decoratedAvatarViewModel?: { avatar?: { avatarViewModel?: { image?: unknown } } } })
        ?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image;
    const parsedAvatar = extractBestThumbUrl(avatarSources);
    if (parsedAvatar) avatar = parsedAvatar;

    const bannerSources = (pageHeader.banner as { imageBannerViewModel?: { image?: unknown } })?.imageBannerViewModel?.image;
    const parsedBanner = extractBestThumbUrl(bannerSources);
    if (parsedBanner) banner = parsedBanner;

    const metaRows =
      ((pageHeader.metadata as { contentMetadataViewModel?: { metadataRows?: Array<{ metadataParts?: Array<{ text?: { content?: string } }> }> } })
        ?.contentMetadataViewModel?.metadataRows) || [];
    for (const row of metaRows) {
      for (const part of row.metadataParts || []) {
        const txt = part.text?.content?.trim();
        if (!txt) continue;
        if (txt.startsWith('@')) handle = txt;
        else if (/subscriber/i.test(txt)) subscribers = txt;
        else if (/video/i.test(txt)) videoCount = txt;
      }
    }
    const descPreview = (pageHeader.description as { descriptionPreviewViewModel?: { description?: { content?: string } } })
      ?.descriptionPreviewViewModel?.description?.content;
    if (descPreview) description = descPreview;
  }

  if (!name) {
    name = readText((data.metadata as { channelMetadataRenderer?: { title?: unknown } })?.channelMetadataRenderer?.title) || 'YouTube Channel';
  }
  if (!description) {
    description = String((data.metadata as { channelMetadataRenderer?: { description?: string } })?.channelMetadataRenderer?.description || '');
  }

  const parsed = collectYouTubeItems(data.contents, {
    name,
    id: browseId,
    avatar,
  });

  return {
    channelId: browseId,
    name,
    handle,
    avatar,
    banner,
    subscribers,
    videoCount,
    description,
    verified,
    videos: parsed.videos,
    continuation: parsed.continuation,
  };
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'");
}

function extractXmlTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? decodeXmlEntities(m[1].trim()) : '';
}

function formatRelativePublished(isoDate: string): string {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks} week${weeks === 1 ? '' : 's'} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? '' : 's'} ago`;
  const years = Math.floor(days / 365);
  return `${years} year${years === 1 ? '' : 's'} ago`;
}

function formatCompactViews(rawCount: string): string {
  const n = Number.parseInt(rawCount, 10);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B views`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K views`;
  return `${n} views`;
}

export async function fetchYouTubeSubscriptions(channelIds: string[]): Promise<YouTubeVideoItem[]> {
  const validIds = Array.from(
    new Set(channelIds.map((id) => id.trim()).filter((id) => isValidChannelId(id)))
  ).slice(0, 12);

  if (validIds.length === 0) return [];

  const collected: Array<{ item: YouTubeVideoItem; ts: number }> = [];

  const settled = await Promise.allSettled(
    validIds.map(async (channelId) => {
      const res = await fetch(
        `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
        {
          headers: { 'User-Agent': YOUTUBE_UA },
          signal: AbortSignal.timeout(7000),
        }
      );
      if (!res.ok) return [];
      const xml = await res.text();
      const channelAuthor = extractXmlTag(xml.split('<entry>')[0] || '', 'name') || 'YouTube Channel';
      const entries = xml.split('<entry>').slice(1, 9);
      const out: Array<{ item: YouTubeVideoItem; ts: number }> = [];

      for (const entry of entries) {
        const videoId = extractXmlTag(entry, 'yt:videoId');
        const title = extractXmlTag(entry, 'title');
        if (!isValidYouTubeId(videoId) || !title) continue;
        const publishedIso = extractXmlTag(entry, 'published');
        const ts = Date.parse(publishedIso) || 0;
        const thumbMatch = entry.match(/<media:thumbnail[^>]+url="([^"]+)"/i);
        const viewsMatch = entry.match(/<media:statistics[^>]+views="(\d+)"/i);
        const thumbRaw = thumbMatch ? decodeXmlEntities(thumbMatch[1]) : null;
        const linkMatch = entry.match(/<link[^>]+href="([^"]+)"/i);
        const isShort = Boolean(linkMatch && linkMatch[1].includes('/shorts/'));

        out.push({
          ts,
          item: {
            videoId,
            title,
            channelName: channelAuthor,
            channelId,
            channelAvatar: '',
            thumbnail: toYouTubeImgProxyUrl(thumbRaw, videoId),
            duration: isShort ? 'SHORTS' : '',
            views: viewsMatch ? formatCompactViews(viewsMatch[1]) : '',
            published: formatRelativePublished(publishedIso),
            isLive: false,
            isShort,
            verified: false,
          },
        });
      }
      return out;
    })
  );

  for (const r of settled) {
    if (r.status === 'fulfilled') {
      collected.push(...r.value);
    }
  }

  collected.sort((a, b) => b.ts - a.ts);
  const seen = new Set<string>();
  const merged: YouTubeVideoItem[] = [];
  for (const entry of collected) {
    if (seen.has(entry.item.videoId)) continue;
    seen.add(entry.item.videoId);
    merged.push(entry.item);
    if (merged.length >= 48) break;
  }
  return merged;
}

