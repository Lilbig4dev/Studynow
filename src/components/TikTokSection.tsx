import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Search,
  X,
  Heart,
  MessageCircle,
  Bookmark,
  Volume2,
  VolumeX,
  Share2,
  ExternalLink,
  ChevronUp,
  ChevronDown,
  Play,
  Music2,
  Loader2,
  AlertCircle,
  Check,
  CheckCircle2,
  UserPlus,
  UserCheck,
  Flame,
  Gamepad2,
  Laugh,
  Music,
  Trophy,
  Utensils,
  Sparkles,
  Cpu,
  Smile,
  Boxes,
  Users,
  History,
  LayoutGrid,
  Smartphone,
  RefreshCw,
  Trash2,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Images,
} from 'lucide-react';
import { buildTikTokEmbedUrl, parseVideoLink } from '../utils/videoLinkParser';
import { useVerticalReelSwipe } from '../hooks/useVerticalReelSwipe';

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

type LibraryTab = 'following' | 'liked' | 'saved' | 'history';
type ActiveTabId = TikTokFeedCategory | LibraryTab;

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
  isPhotoPost?: boolean;
  images?: string[];
  codec?: 'avc1' | 'hvc1' | 'audio' | 'unknown';
  sizeBytes?: number;
}

interface TikTokCreatorProfile {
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

interface TikTokProfileVideoStub {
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

interface TikTokCreatorProfileResponse {
  profile: TikTokCreatorProfile;
  videos: TikTokProfileVideoStub[];
  source: 'embed' | 'page';
  rateLimited?: boolean;
}

function detectBrowserHevcSupport(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const v = document.createElement('video');
    const c1 = v.canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"');
    const c2 = v.canPlayType('video/mp4; codecs="hev1.1.6.L93.B0"');
    return c1 === 'probably' || c2 === 'probably';
  } catch {
    return false;
  }
}

function extractTikTokHandleFromInput(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('@') && !trimmed.includes(' ')) {
    const clean = trimmed.replace(/^@+/, '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40);
    return clean || null;
  }
  const m = trimmed.match(/^(?:https?:\/\/)?(?:www\.|m\.)?tiktok\.com\/@([a-zA-Z0-9._-]{1,40})\/?(?:\?.*)?$/i);
  if (m && !trimmed.includes('/video/')) {
    return m[1] || null;
  }
  return null;
}

interface TikTokCommentItem {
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

interface TikTokFeedPayload {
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

interface FollowedCreator {
  id: string;
  uniqueId: string;
  nickname: string;
  avatar: string;
  verified?: boolean;
  followedAt: number;
}

const TT_LIKED_KEY = 'studymath_tt_liked_v1';
const TT_SAVED_KEY = 'studymath_tt_saved_v1';
const TT_HISTORY_KEY = 'studymath_tt_history_v1';
const TT_FOLLOWING_KEY = 'studymath_tt_following_v1';
const TT_CREATOR_CACHE_KEY = 'studymath_tt_creator_clips_v1';

const CATEGORY_TABS: Array<{
  id: ActiveTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'feed' | 'library';
}> = [
  { id: 'foryou', label: 'For You', icon: Flame, group: 'feed' },
  { id: 'gaming', label: 'Gaming', icon: Gamepad2, group: 'feed' },
  { id: 'funny', label: 'Funny', icon: Laugh, group: 'feed' },
  { id: 'music', label: 'Music', icon: Music, group: 'feed' },
  { id: 'sports', label: 'Sports', icon: Trophy, group: 'feed' },
  { id: 'food', label: 'Food', icon: Utensils, group: 'feed' },
  { id: 'dance', label: 'Dance', icon: Sparkles, group: 'feed' },
  { id: 'tech', label: 'Tech', icon: Cpu, group: 'feed' },
  { id: 'memes', label: 'Memes', icon: Smile, group: 'feed' },
  { id: 'minecraft', label: 'Minecraft', icon: Boxes, group: 'feed' },
  { id: 'following', label: 'Following', icon: Users, group: 'library' },
  { id: 'liked', label: 'Liked', icon: Heart, group: 'library' },
  { id: 'saved', label: 'Saved', icon: Bookmark, group: 'library' },
  { id: 'history', label: 'History', icon: History, group: 'library' },
];

function isLibraryTab(tab: ActiveTabId): tab is LibraryTab {
  return tab === 'following' || tab === 'liked' || tab === 'saved' || tab === 'history';
}

function readStoredList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeStoredList<T>(key: string, items: T[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function formatCompact(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '0';
  if (count >= 1_000_000_000) return `${(count / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.floor(count));
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function TikTokLogoMark({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d="M15.8 3c.3 2.1 1.6 3.7 3.7 4v3a6.9 6.9 0 0 1-3.7-1.1v5.9a5.4 5.4 0 1 1-4.6-5.3v3a2.4 2.4 0 1 0 1.6 2.3V3h3z"
        fill="#25f4ee"
        transform="translate(-0.7, -0.5)"
      />
      <path
        d="M15.8 3c.3 2.1 1.6 3.7 3.7 4v3a6.9 6.9 0 0 1-3.7-1.1v5.9a5.4 5.4 0 1 1-4.6-5.3v3a2.4 2.4 0 1 0 1.6 2.3V3h3z"
        fill="#fe2c55"
        transform="translate(0.7, 0.5)"
      />
      <path
        d="M15.8 3c.3 2.1 1.6 3.7 3.7 4v3a6.9 6.9 0 0 1-3.7-1.1v5.9a5.4 5.4 0 1 1-4.6-5.3v3a2.4 2.4 0 1 0 1.6 2.3V3h3z"
        fill="#ffffff"
      />
    </svg>
  );
}

function SafeAvatar({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className: string;
}) {
  const [failed, setFailed] = useState(!src);
  useEffect(() => {
    setFailed(!src);
  }, [src]);

  if (failed || !src) {
    return (
      <div
        className={`${className} bg-[#1c2333] text-slate-300 flex items-center justify-center font-bold text-xs uppercase select-none`}
      >
        {(alt || 'TT').replace(/^@/, '').slice(0, 2)}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className={`${className} object-cover bg-[#1c2333]`}
      onError={() => setFailed(true)}
    />
  );
}

export const TikTokSection: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ActiveTabId>('foryou');
  const [viewMode, setViewMode] = useState<'feed' | 'grid'>('feed');

  // Search state
  const [searchInput, setSearchInput] = useState('');
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [searchSourceLabel, setSearchSourceLabel] = useState('');

  // Feed state
  const [videos, setVideos] = useState<TikTokVideoItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [cursor, setCursor] = useState('0');
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [challengeStats, setChallengeStats] = useState<{
    name: string;
    viewCount: number;
    userCount: number;
  } | null>(null);

  // Player controls state
  const [isMuted, setIsMuted] = useState(true);
  const [isPaused, setIsPaused] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [hasDecodedFrame, setHasDecodedFrame] = useState(false);
  const [photoSlideIdx, setPhotoSlideIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [useEmbedFallback, setUseEmbedFallback] = useState(false);
  const [streamNotice, setStreamNotice] = useState<string | null>(null);
  const [likeFlash, setLikeFlash] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const browserSupportsHevc = useMemo(() => detectBrowserHevcSupport(), []);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Creator Channel view state
  const [activeChannelHandle, setActiveChannelHandle] = useState<string | null>(null);
  const [channelData, setChannelData] = useState<TikTokCreatorProfileResponse | null>(null);
  const [channelLoading, setChannelLoading] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);
  const [channelResolvingVideoId, setChannelResolvingVideoId] = useState<string | null>(null);
  const [previousViewMode, setPreviousViewMode] = useState<'feed' | 'grid'>('feed');
  const [inChannelQueue, setInChannelQueue] = useState(false);

  // Comments drawer state
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<TikTokCommentItem[]>([]);
  const [commentsCursor, setCommentsCursor] = useState('0');
  const [commentsHasMore, setCommentsHasMore] = useState(false);
  const [commentsTotal, setCommentsTotal] = useState(0);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [commentsForVideoId, setCommentsForVideoId] = useState<string | null>(null);

  // Persistent local libraries
  const [likedVideos, setLikedVideos] = useState<TikTokVideoItem[]>(() =>
    readStoredList<TikTokVideoItem>(TT_LIKED_KEY)
  );
  const [savedVideos, setSavedVideos] = useState<TikTokVideoItem[]>(() =>
    readStoredList<TikTokVideoItem>(TT_SAVED_KEY)
  );
  const [historyVideos, setHistoryVideos] = useState<TikTokVideoItem[]>(() =>
    readStoredList<TikTokVideoItem>(TT_HISTORY_KEY)
  );
  const [following, setFollowing] = useState<FollowedCreator[]>(() =>
    readStoredList<FollowedCreator>(TT_FOLLOWING_KEY)
  );
  const [creatorClips, setCreatorClips] = useState<TikTokVideoItem[]>(() =>
    readStoredList<TikTokVideoItem>(TT_CREATOR_CACHE_KEY)
  );

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastTapAtRef = useRef<number>(0);
  const singleTapTimerRef = useRef<number | null>(null);
  const sectionRef = useRef<HTMLDivElement | null>(null);

  // Persist lists
  useEffect(() => writeStoredList(TT_LIKED_KEY, likedVideos), [likedVideos]);
  useEffect(() => writeStoredList(TT_SAVED_KEY, savedVideos), [savedVideos]);
  useEffect(() => writeStoredList(TT_HISTORY_KEY, historyVideos), [historyVideos]);
  useEffect(() => writeStoredList(TT_FOLLOWING_KEY, following), [following]);
  useEffect(() => writeStoredList(TT_CREATOR_CACHE_KEY, creatorClips), [creatorClips]);

  const likedIdSet = useMemo(() => new Set(likedVideos.map((v) => v.videoId)), [likedVideos]);
  const savedIdSet = useMemo(() => new Set(savedVideos.map((v) => v.videoId)), [savedVideos]);
  const followedIdSet = useMemo(
    () => new Set(following.map((c) => c.uniqueId.toLowerCase())),
    [following]
  );

  const activeVideos = useMemo(() => {
    if (activeSearchQuery) return videos;
    if (activeTab === 'liked') return likedVideos;
    if (activeTab === 'saved') return savedVideos;
    if (activeTab === 'history') return historyVideos;
    if (activeTab === 'following') {
      return creatorClips.filter((v) => followedIdSet.has(v.author.uniqueId.toLowerCase()));
    }
    return videos;
  }, [
    activeSearchQuery,
    activeTab,
    videos,
    likedVideos,
    savedVideos,
    historyVideos,
    creatorClips,
    followedIdSet,
  ]);

  const currentVideo = activeVideos[activeIndex] || null;

  // Keep activeIndex in bounds when lists shrink
  useEffect(() => {
    if (activeVideos.length === 0) {
      setActiveIndex(0);
    } else if (activeIndex >= activeVideos.length) {
      setActiveIndex(activeVideos.length - 1);
    }
  }, [activeVideos.length, activeIndex]);

  // Cache videos from followed creators
  useEffect(() => {
    if (videos.length === 0 || followedIdSet.size === 0) return;
    const matches = videos.filter((v) => followedIdSet.has(v.author.uniqueId.toLowerCase()));
    if (matches.length === 0) return;
    setCreatorClips((prev) => {
      const seen = new Set(prev.map((p) => p.videoId));
      const added = matches.filter((m) => !seen.has(m.videoId));
      if (added.length === 0) return prev;
      return [...added, ...prev].slice(0, 120);
    });
  }, [videos, followedIdSet]);

  // Load feed for category
  const loadFeed = useCallback(
    async (category: TikTokFeedCategory, nextCursor = '0', append = false) => {
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
      }

      try {
        const res = await fetch(
          `/api/tiktok/feed?category=${encodeURIComponent(category)}&cursor=${encodeURIComponent(nextCursor)}&region=US`
        );
        const data = (await res.json()) as TikTokFeedPayload & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'Could not load TikTok feed.');
        }

        const incoming = Array.isArray(data.videos) ? data.videos : [];
        setVideos((prev) => {
          if (!append) return incoming;
          const seen = new Set(prev.map((v) => v.videoId));
          return [...prev, ...incoming.filter((v) => !seen.has(v.videoId))];
        });
        setCursor(String(data.cursor ?? '0'));
        setHasMore(Boolean(data.hasMore) && incoming.length > 0);
        setChallengeStats(
          data.challenge
            ? {
                name: data.challenge.name,
                viewCount: data.challenge.viewCount,
                userCount: data.challenge.userCount,
              }
            : null
        );
        if (!append) {
          setActiveIndex(0);
          setUseEmbedFallback(false);
          setProgress(0);
        }
      } catch (err) {
        if (!append) {
          setError(err instanceof Error ? err.message : 'Failed to load TikTok feed.');
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    []
  );

  // Load search (supports hashtags/topics AND direct TikTok video/share links)
  const runSearch = useCallback(async (rawQuery: string, nextCursor = '0', append = false) => {
    const query = rawQuery.trim();
    if (!query) return;

    if (append) setLoadingMore(true);
    else {
      setLoading(true);
      setError(null);
      setActiveSearchQuery(query);
      setViewMode('feed');
    }

    try {
      let queryToSend = query;

      // Resolve short share links (vm.tiktok.com / vt.tiktok.com / tiktok.com/t/...) first if needed
      const parsed = parseVideoLink(query);
      if (parsed && parsed.platform === 'tiktok' && parsed.needsServerResolve) {
        const resolveRes = await fetch(`/api/video/resolve?url=${encodeURIComponent(query)}`);
        if (resolveRes.ok) {
          const resolved = (await resolveRes.json()) as { canonicalUrl?: string; id?: string };
          if (resolved.canonicalUrl) queryToSend = resolved.canonicalUrl;
          else if (resolved.id) queryToSend = resolved.id;
        }
      }

      const res = await fetch(
        `/api/tiktok/search?q=${encodeURIComponent(queryToSend)}&cursor=${encodeURIComponent(nextCursor)}`
      );
      const data = (await res.json()) as TikTokFeedPayload & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Search failed.');
      }

      const incoming = Array.isArray(data.videos) ? data.videos : [];
      setVideos((prev) => {
        if (!append) return incoming;
        const seen = new Set(prev.map((v) => v.videoId));
        return [...prev, ...incoming.filter((v) => !seen.has(v.videoId))];
      });
      setCursor(String(data.cursor ?? '0'));
      setHasMore(Boolean(data.hasMore) && incoming.length > 0);
      setSearchSourceLabel(data.sourceLabel || '');
      setChallengeStats(
        data.challenge
          ? {
              name: data.challenge.name,
              viewCount: data.challenge.viewCount,
              userCount: data.challenge.userCount,
            }
          : null
      );
      if (!append) {
        setActiveIndex(0);
        setUseEmbedFallback(false);
        setProgress(0);
        if (incoming.length === 0) {
          setError(`No TikToks found for "${query}". Try a single hashtag like "cats" or paste a TikTok video link.`);
        }
      }
    } catch (err) {
      if (!append) {
        setError(err instanceof Error ? err.message : 'Search failed.');
        setVideos([]);
      }
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  // Open any TikTok creator's channel directly
  const openCreatorChannel = useCallback(
    async (rawHandle: string) => {
      const cleanHandle = rawHandle.trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40);
      if (!cleanHandle) return;
      if (!activeChannelHandle) {
        setPreviousViewMode(viewMode);
      }
      setCommentsOpen(false);
      setActiveChannelHandle(cleanHandle);
      setChannelLoading(true);
      setChannelError(null);
      setChannelData(null);

      try {
        const res = await fetch(`/api/tiktok/profile?handle=${encodeURIComponent(cleanHandle)}`);
        const data = (await res.json()) as TikTokCreatorProfileResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || `Could not load @${cleanHandle}'s channel.`);
        }
        setChannelData(data);
      } catch (err) {
        setChannelError(
          err instanceof Error ? err.message : `Could not load @${cleanHandle}'s channel.`
        );
      } finally {
        setChannelLoading(false);
      }
    },
    [activeChannelHandle, viewMode]
  );

  // Play a video directly from a creator's channel inside our smooth vertical swipe player
  const playFromCreatorChannel = useCallback(
    async (stub: TikTokProfileVideoStub, allStubs: TikTokProfileVideoStub[]) => {
      setChannelResolvingVideoId(stub.videoId);
      setChannelError(null);
      try {
        const res = await fetch(`/api/tiktok/video?id=${encodeURIComponent(stub.videoId)}`);
        const data = (await res.json()) as { video?: TikTokVideoItem; error?: string };
        if (!res.ok || !data.video) {
          throw new Error(data.error || 'Could not load that video right now.');
        }

        const resolvedPrimary = data.video;
        // Build a queue starting with the clicked clip; other clips resolve as the user swipes to them
        const queue: TikTokVideoItem[] = allStubs.map((s) =>
          s.videoId === resolvedPrimary.videoId
            ? resolvedPrimary
            : {
                videoId: s.videoId,
                region: resolvedPrimary.region || 'US',
                title: s.title,
                cover: s.cover,
                duration: 0,
                playUrl: '',
                canonicalUrl: s.canonicalUrl,
                createTime: 0,
                publishedAgo: '',
                playCount: s.playCount,
                diggCount: 0,
                commentCount: 0,
                shareCount: 0,
                collectCount: 0,
                viewsLabel: s.viewsLabel,
                likesLabel: '0',
                commentsLabel: '0',
                sharesLabel: '0',
                savesLabel: '0',
                author: {
                  id: resolvedPrimary.author.id,
                  uniqueId: s.authorUniqueId || resolvedPrimary.author.uniqueId,
                  nickname: resolvedPrimary.author.nickname,
                  avatar: resolvedPrimary.author.avatar,
                  verified: resolvedPrimary.author.verified,
                },
                music: null,
                isPhotoPost: false,
                images: [],
                codec: 'unknown',
              }
        );

        const startIdx = Math.max(0, queue.findIndex((q) => q.videoId === resolvedPrimary.videoId));
        setVideos(queue);
        setActiveSearchQuery(`@${resolvedPrimary.author.uniqueId}`);
        setSearchSourceLabel(`@${resolvedPrimary.author.uniqueId}`);
        setChallengeStats(null);
        setHasMore(false);
        setInChannelQueue(true);
        setActiveChannelHandle(null);
        setActiveIndex(startIdx);
        setViewMode('feed');
      } catch (err) {
        setChannelError(err instanceof Error ? err.message : 'Could not open that video.');
      } finally {
        setChannelResolvingVideoId(null);
      }
    },
    []
  );

  // Lazy-resolve stub videos when swiping through a creator's channel queue
  useEffect(() => {
    if (!inChannelQueue || !currentVideo || currentVideo.playUrl || currentVideo.isPhotoPost) return;
    let cancelled = false;
    fetch(`/api/tiktok/video?id=${encodeURIComponent(currentVideo.videoId)}`)
      .then((r) => r.json())
      .then((json: { video?: TikTokVideoItem }) => {
        if (cancelled || !json.video) return;
        setVideos((prev) =>
          prev.map((item) => (item.videoId === json.video!.videoId ? json.video! : item))
        );
      })
      .catch(() => {
        // Fallback embed player will handle playback automatically
      });
    return () => {
      cancelled = true;
    };
  }, [inChannelQueue, currentVideo?.videoId, currentVideo?.playUrl, currentVideo?.isPhotoPost]);

  // Load initial feed or whenever category changes
  useEffect(() => {
    if (activeSearchQuery) return;
    if (isLibraryTab(activeTab)) {
      setLoading(false);
      setError(null);
      setChallengeStats(null);
      return;
    }
    void loadFeed(activeTab, '0', false);
  }, [activeTab, activeSearchQuery, loadFeed]);

  // Reset player state when active video changes & append to watch history
  useEffect(() => {
    const isUnsupportedHevc = Boolean(
      currentVideo &&
        !currentVideo.isPhotoPost &&
        currentVideo.codec === 'hvc1' &&
        !browserSupportsHevc
    );
    setProgress(0);
    setPhotoSlideIdx(0);
    setDurationSec(currentVideo?.duration || 0);
    setIsPaused(false);
    setHasDecodedFrame(false);
    setIsBuffering(!isUnsupportedHevc && Boolean(currentVideo?.playUrl));
    setUseEmbedFallback(isUnsupportedHevc);
    setStreamNotice(isUnsupportedHevc ? 'Playing in TikTok player for best compatibility.' : null);

    if (currentVideo) {
      setHistoryVideos((prev) => [
        currentVideo,
        ...prev.filter((v) => v.videoId !== currentVideo.videoId),
      ].slice(0, 100));
    }

    if (commentsOpen && currentVideo && commentsForVideoId !== currentVideo.videoId) {
      void loadComments(currentVideo, '0', false);
    }
  }, [currentVideo?.videoId, currentVideo?.playUrl, currentVideo?.codec, browserSupportsHevc]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-prefetch more when user gets near the end of feed/search
  useEffect(() => {
    if (loading || loadingMore || !hasMore || activeChannelHandle) return;
    if (isLibraryTab(activeTab) && !activeSearchQuery) return;
    if (activeVideos.length > 0 && activeIndex >= activeVideos.length - 3) {
      if (activeSearchQuery) {
        void runSearch(activeSearchQuery, cursor, true);
      } else if (!isLibraryTab(activeTab)) {
        void loadFeed(activeTab, cursor, true);
      }
    }
  }, [activeIndex, activeVideos.length, hasMore, loading, loadingMore, activeTab, activeSearchQuery, cursor, loadFeed, runSearch, activeChannelHandle]);

  // Sync mute state cleanly across both <video> and slideshow <audio> without reload
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
    }
    if (audioRef.current) {
      audioRef.current.muted = isMuted;
    }
  }, [isMuted]);

  // Black-screen guard: if video plays audio without decoding any video frames, switch to TikTok embed
  useEffect(() => {
    if (!currentVideo || currentVideo.isPhotoPost || useEmbedFallback || !currentVideo.playUrl) return;
    const timer = window.setTimeout(() => {
      const el = videoRef.current;
      if (el && el.readyState >= 2 && el.videoWidth === 0) {
        setUseEmbedFallback(true);
        setIsBuffering(false);
        setStreamNotice('Switched to TikTok player because this clip uses an unsupported video format.');
      }
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [currentVideo?.videoId, currentVideo?.playUrl, useEmbedFallback]);

  // Load comments
  const loadComments = useCallback(
    async (video: TikTokVideoItem, nextCursor = '0', append = false) => {
      setCommentsLoading(true);
      if (!append) {
        setCommentsError(null);
        setComments([]);
        setCommentsForVideoId(video.videoId);
      }
      try {
        const res = await fetch(
          `/api/tiktok/comments?url=${encodeURIComponent(video.canonicalUrl)}&cursor=${encodeURIComponent(nextCursor)}`
        );
        const data = (await res.json()) as {
          comments?: TikTokCommentItem[];
          cursor?: string;
          hasMore?: boolean;
          total?: number;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error || 'Could not load comments.');
        }
        const list = Array.isArray(data.comments) ? data.comments : [];
        setComments((prev) => {
          if (!append) return list;
          const seen = new Set(prev.map((c) => c.commentId));
          return [...prev, ...list.filter((c) => !seen.has(c.commentId))];
        });
        setCommentsCursor(String(data.cursor ?? '0'));
        setCommentsHasMore(Boolean(data.hasMore) && list.length > 0);
        setCommentsTotal(typeof data.total === 'number' ? data.total : video.commentCount);
      } catch (err) {
        setCommentsError(err instanceof Error ? err.message : 'Failed to load comments.');
      } finally {
        setCommentsLoading(false);
      }
    },
    []
  );

  const toggleComments = () => {
    if (!currentVideo) return;
    if (commentsOpen) {
      setCommentsOpen(false);
    } else {
      setCommentsOpen(true);
      if (commentsForVideoId !== currentVideo.videoId) {
        void loadComments(currentVideo, '0', false);
      }
    }
  };

  const toggleLike = useCallback((video: TikTokVideoItem) => {
    setLikedVideos((prev) => {
      const exists = prev.some((v) => v.videoId === video.videoId);
      if (exists) return prev.filter((v) => v.videoId !== video.videoId);
      return [video, ...prev].slice(0, 200);
    });
  }, []);

  const toggleSave = useCallback((video: TikTokVideoItem) => {
    setSavedVideos((prev) => {
      const exists = prev.some((v) => v.videoId === video.videoId);
      if (exists) return prev.filter((v) => v.videoId !== video.videoId);
      return [video, ...prev].slice(0, 200);
    });
  }, []);

  const toggleFollow = useCallback((video: TikTokVideoItem) => {
    const key = video.author.uniqueId.toLowerCase();
    setFollowing((prev) => {
      const exists = prev.some((c) => c.uniqueId.toLowerCase() === key);
      if (exists) return prev.filter((c) => c.uniqueId.toLowerCase() !== key);
      setCreatorClips((clips) => {
        if (clips.some((c) => c.videoId === video.videoId)) return clips;
        return [video, ...clips].slice(0, 120);
      });
      return [
        {
          id: video.author.id,
          uniqueId: video.author.uniqueId,
          nickname: video.author.nickname,
          avatar: video.author.avatar,
          verified: video.author.verified,
          followedAt: Date.now(),
        },
        ...prev,
      ];
    });
  }, []);

  const reel = useVerticalReelSwipe({
    activeIndex,
    totalItems: activeVideos.length,
    onChangeIndex: setActiveIndex,
    disabled: viewMode !== 'feed' || commentsOpen || activeVideos.length === 0 || Boolean(activeChannelHandle),
  });

  // Preload adjacent TikTok covers so the incoming slide appears instantaneously when swiping
  useEffect(() => {
    const nextCover = activeVideos[activeIndex + 1]?.cover;
    const prevCover = activeVideos[activeIndex - 1]?.cover;
    [nextCover, prevCover].forEach((src) => {
      if (!src) return;
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = src;
    });
  }, [activeIndex, activeVideos]);

  const goNext = useCallback(() => {
    reel.triggerSlide(1);
  }, [reel]);

  const goPrev = useCallback(() => {
    reel.triggerSlide(-1);
  }, [reel]);

  const togglePlayPause = useCallback(() => {
    if (currentVideo?.isPhotoPost) {
      const a = audioRef.current;
      if (!a) return;
      if (a.paused) {
        a.play().catch(() => {});
        setIsPaused(false);
      } else {
        a.pause();
        setIsPaused(true);
      }
      return;
    }
    const el = videoRef.current;
    if (!el || useEmbedFallback) return;
    if (el.paused) {
      el.play().catch(() => {});
      setIsPaused(false);
    } else {
      el.pause();
      setIsPaused(true);
    }
  }, [useEmbedFallback, currentVideo?.isPhotoPost]);

  const handleVideoSurfaceClick = () => {
    if (!currentVideo) return;
    if (reel.suppressClickRef.current) {
      reel.suppressClickRef.current = false;
      return;
    }
    const now = Date.now();
    if (now - lastTapAtRef.current < 280) {
      // Double-tap -> Like!
      if (singleTapTimerRef.current) {
        window.clearTimeout(singleTapTimerRef.current);
        singleTapTimerRef.current = null;
      }
      if (!likedIdSet.has(currentVideo.videoId)) {
        toggleLike(currentVideo);
      }
      setLikeFlash(true);
      window.setTimeout(() => setLikeFlash(false), 650);
      lastTapAtRef.current = 0;
      return;
    }
    lastTapAtRef.current = now;
    singleTapTimerRef.current = window.setTimeout(() => {
      togglePlayPause();
      singleTapTimerRef.current = null;
    }, 240);
  };

  // Keyboard shortcuts when inside TikTok tab
  useEffect(() => {
    if (viewMode !== 'feed') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowDown' || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        goPrev();
      } else if (e.key === ' ' && currentVideo && !useEmbedFallback) {
        e.preventDefault();
        togglePlayPause();
      } else if (e.key.toLowerCase() === 'm') {
        e.preventDefault();
        setIsMuted((m) => !m);
      } else if (e.key.toLowerCase() === 'l' && currentVideo) {
        e.preventDefault();
        toggleLike(currentVideo);
      } else if (e.key === 'Escape' && commentsOpen) {
        setCommentsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, goNext, goPrev, togglePlayPause, toggleLike, currentVideo, useEmbedFallback, commentsOpen]);

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = videoRef.current;
    if (!el || !el.duration || !Number.isFinite(el.duration)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * el.duration;
    setProgress(ratio * 100);
  };

  const handleCopyLink = async (video: TikTokVideoItem) => {
    try {
      await navigator.clipboard.writeText(video.canonicalUrl);
      setCopiedId(video.videoId);
      window.setTimeout(() => setCopiedId((id) => (id === video.videoId ? null : id)), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const handleSelectCategory = (tab: ActiveTabId) => {
    setActiveChannelHandle(null);
    setInChannelQueue(false);
    setActiveSearchQuery('');
    setSearchInput('');
    setSearchSourceLabel('');
    setError(null);
    setActiveTab(tab);
    setActiveIndex(0);
    if (isLibraryTab(tab)) {
      setViewMode('grid');
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) {
      setActiveChannelHandle(null);
      setInChannelQueue(false);
      setActiveSearchQuery('');
      setSearchSourceLabel('');
      if (!isLibraryTab(activeTab)) void loadFeed(activeTab, '0', false);
      return;
    }
    const profileHandle = extractTikTokHandleFromInput(q);
    if (profileHandle) {
      void openCreatorChannel(profileHandle);
      return;
    }
    setActiveChannelHandle(null);
    setInChannelQueue(false);
    void runSearch(q, '0', false);
  };

  const isLiked = currentVideo ? likedIdSet.has(currentVideo.videoId) : false;
  const isSaved = currentVideo ? savedIdSet.has(currentVideo.videoId) : false;
  const isFollowed = currentVideo
    ? followedIdSet.has(currentVideo.author.uniqueId.toLowerCase())
    : false;
  const displayedLikes = currentVideo
    ? formatCompact(currentVideo.diggCount + (isLiked ? 1 : 0))
    : '0';

  return (
    <section
      ref={sectionRef}
      className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 space-y-4"
    >
      {/* Top Bar: Brand + Hashtag/Link Search + View Switch */}
      <div className="flex flex-col md:flex-row md:items-center gap-3 justify-between">
        <div className="flex items-center gap-2.5 shrink-0">
          <TikTokLogoMark className="w-6 h-6 shrink-0" />
          <div className="leading-tight">
            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
              TikTok
            </h1>
            {activeSearchQuery && searchSourceLabel ? (
              <p className="text-xs text-[#25f4ee] font-medium truncate max-w-[240px]">
                {searchSourceLabel}
                {challengeStats && challengeStats.viewCount > 0
                  ? ` · ${formatCompact(challengeStats.viewCount)} views`
                  : ''}
              </p>
            ) : challengeStats && challengeStats.viewCount > 0 ? (
              <p className="text-xs text-slate-400 tabular-nums">
                #{challengeStats.name} · {formatCompact(challengeStats.viewCount)} views
              </p>
            ) : null}
          </div>
        </div>

        <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 flex-1 max-w-2xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search #hashtag, @username, or paste a TikTok link..."
              className="w-full h-10 pl-10 pr-9 rounded-lg bg-[#111520] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#25f4ee]/60"
            />
            {(searchInput || activeSearchQuery || activeChannelHandle) && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchInput('');
                  setActiveSearchQuery('');
                  setActiveChannelHandle(null);
                  setInChannelQueue(false);
                  setSearchSourceLabel('');
                  if (!isLibraryTab(activeTab)) void loadFeed(activeTab, '0', false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <button
            type="submit"
            className="h-10 px-4 rounded-lg bg-white text-slate-950 hover:bg-slate-200 text-xs font-bold whitespace-nowrap transition-colors shrink-0"
          >
            Search
          </button>
        </form>

        <div className="flex items-center gap-1.5 shrink-0 self-end md:self-auto">
          <button
            type="button"
            onClick={() => setViewMode('feed')}
            title="Vertical Feed View"
            className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
              viewMode === 'feed'
                ? 'bg-white/[0.12] border-white/[0.2] text-white'
                : 'bg-[#111520] border-white/[0.08] text-slate-400 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Feed</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('grid')}
            title="Grid View"
            className={`h-9 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition-colors ${
              viewMode === 'grid'
                ? 'bg-white/[0.12] border-white/[0.2] text-white'
                : 'bg-[#111520] border-white/[0.08] text-slate-400 hover:text-white'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Grid</span>
          </button>
          {!isLibraryTab(activeTab) && !activeSearchQuery && (
            <button
              type="button"
              onClick={() => void loadFeed(activeTab, '0', false)}
              title="Refresh feed"
              aria-label="Refresh feed"
              className="h-9 w-9 rounded-lg bg-[#111520] border border-white/[0.08] text-slate-400 hover:text-white flex items-center justify-center transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {/* Category & Library Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {CATEGORY_TABS.map(({ id, label, icon: Icon, group }) => {
          const active = !activeSearchQuery && activeTab === id;
          const count =
            id === 'liked'
              ? likedVideos.length
              : id === 'saved'
                ? savedVideos.length
                : id === 'following'
                  ? following.length
                  : 0;
          return (
            <React.Fragment key={id}>
              {id === 'following' && (
                <span className="h-5 w-px bg-white/[0.1] mx-1 shrink-0" aria-hidden="true" />
              )}
              <button
                type="button"
                onClick={() => handleSelectCategory(id)}
                className={`h-9 px-3 rounded-lg text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 shrink-0 transition-colors border ${
                  active
                    ? group === 'feed'
                      ? 'bg-[#fe2c55]/20 border-[#fe2c55]/50 text-white'
                      : 'bg-[#25f4ee]/15 border-[#25f4ee]/45 text-white'
                    : 'bg-[#111520] border-white/[0.06] text-slate-400 hover:text-white hover:border-white/[0.14]'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 ${
                    active
                      ? group === 'feed'
                        ? 'text-[#fe2c55]'
                        : 'text-[#25f4ee]'
                      : 'text-slate-500'
                  }`}
                />
                <span>{label}</span>
                {count > 0 && (
                  <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                    {count}
                  </span>
                )}
              </button>
            </React.Fragment>
          );
        })}
      </div>

      {/* Following Creators Strip */}
      {!activeChannelHandle && !activeSearchQuery && activeTab === 'following' && following.length > 0 && (
        <div className="flex items-center gap-3 overflow-x-auto pb-2 no-scrollbar border-b border-white/[0.06]">
          {following.map((creator) => (
            <div
              key={creator.uniqueId}
              className="flex items-center gap-2 pr-2 pl-1.5 py-1.5 rounded-lg bg-[#111520] border border-white/[0.07] hover:border-white/[0.18] shrink-0 transition-colors"
            >
              <button
                type="button"
                onClick={() => void openCreatorChannel(creator.uniqueId)}
                className="flex items-center gap-2 text-left min-w-0"
              >
                <SafeAvatar
                  src={creator.avatar}
                  alt={creator.nickname}
                  className="w-7 h-7 rounded-full shrink-0"
                />
                <div className="min-w-0 leading-tight">
                  <p className="text-xs font-semibold text-white truncate max-w-[120px] hover:underline">
                    @{creator.uniqueId}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate max-w-[120px]">
                    {creator.nickname}
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() =>
                  setFollowing((prev) =>
                    prev.filter((c) => c.uniqueId.toLowerCase() !== creator.uniqueId.toLowerCase())
                  )
                }
                title={`Unfollow @${creator.uniqueId}`}
                aria-label={`Unfollow ${creator.uniqueId}`}
                className="ml-1 text-slate-500 hover:text-rose-400 p-1"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* History Clear Action */}
      {!activeSearchQuery && activeTab === 'history' && historyVideos.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => setHistoryVideos([])}
            className="text-xs font-semibold text-slate-400 hover:text-rose-400 flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear history</span>
          </button>
        </div>
      )}

      {/* Creator Channel View */}
      {activeChannelHandle ? (
        <div className="space-y-5">
          <button
            type="button"
            onClick={() => {
              setActiveChannelHandle(null);
              setViewMode(previousViewMode);
            }}
            className="h-9 px-3 rounded-lg bg-[#111520] hover:bg-white/[0.08] border border-white/[0.08] text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>

          {channelLoading ? (
            <div className="py-24 flex flex-col items-center justify-center gap-3 bg-[#111520] border border-white/[0.07] rounded-2xl">
              <Loader2 className="w-7 h-7 text-[#25f4ee] animate-spin" />
              <p className="text-sm text-slate-300">Loading @{activeChannelHandle}...</p>
            </div>
          ) : channelError && !channelData ? (
            <div className="py-16 px-6 text-center bg-[#111520] border border-white/[0.07] rounded-2xl space-y-3">
              <AlertCircle className="w-7 h-7 text-[#fe2c55] mx-auto" />
              <p className="text-sm text-slate-200">{channelError}</p>
              <button
                type="button"
                onClick={() => void openCreatorChannel(activeChannelHandle)}
                className="h-9 px-4 rounded-lg bg-white text-slate-950 text-xs font-bold hover:bg-slate-200"
              >
                Retry
              </button>
            </div>
          ) : channelData ? (() => {
            const prof = channelData.profile;
            const isChanFollowed = followedIdSet.has(prof.uniqueId.toLowerCase());
            const cachedClips = creatorClips.filter(
              (c) => c.author.uniqueId.toLowerCase() === prof.uniqueId.toLowerCase()
            );

            return (
              <div className="space-y-5">
                {/* Profile Header */}
                <div className="bg-[#111520] border border-white/[0.08] rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                  <div className="flex items-start sm:items-center gap-4 min-w-0">
                    <SafeAvatar
                      src={prof.avatar}
                      alt={prof.nickname}
                      className="w-20 h-20 rounded-full border border-white/15 shrink-0"
                    />
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h2 className="text-xl font-extrabold text-white truncate">
                          {prof.nickname}
                        </h2>
                        {prof.verified && (
                          <CheckCircle2 className="w-4 h-4 text-[#25f4ee] shrink-0" />
                        )}
                      </div>
                      <p className="text-sm text-slate-400">@{prof.uniqueId}</p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300 tabular-nums">
                        <span><strong className="text-white">{prof.followersLabel}</strong> followers</span>
                        <span><strong className="text-white">{prof.followingLabel}</strong> following</span>
                        <span><strong className="text-white">{prof.likesLabel}</strong> likes</span>
                        {prof.videoCount > 0 && (
                          <span><strong className="text-white">{prof.videosLabel}</strong> videos</span>
                        )}
                      </div>
                      {prof.signature && (
                        <p className="text-xs text-slate-300 max-w-xl whitespace-pre-line leading-relaxed pt-1">
                          {prof.signature}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const key = prof.uniqueId.toLowerCase();
                        setFollowing((prev) => {
                          if (prev.some((c) => c.uniqueId.toLowerCase() === key)) {
                            return prev.filter((c) => c.uniqueId.toLowerCase() !== key);
                          }
                          return [
                            {
                              id: prof.id,
                              uniqueId: prof.uniqueId,
                              nickname: prof.nickname,
                              avatar: prof.avatar,
                              verified: prof.verified,
                              followedAt: Date.now(),
                            },
                            ...prev,
                          ];
                        });
                      }}
                      className={`h-9 px-4 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors ${
                        isChanFollowed
                          ? 'bg-white/[0.1] text-white hover:bg-white/[0.16]'
                          : 'bg-[#fe2c55] text-white hover:bg-[#e52349]'
                      }`}
                    >
                      {isChanFollowed ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                      <span>{isChanFollowed ? 'Following' : 'Follow'}</span>
                    </button>
                    <a
                      href={prof.profileUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-9 px-3.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-semibold text-slate-200 flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>TikTok</span>
                    </a>
                  </div>
                </div>

                {channelError && (
                  <div className="p-3 rounded-xl bg-rose-950/30 border border-rose-500/30 text-xs text-rose-200 flex items-center justify-between">
                    <span>{channelError}</span>
                    <button type="button" onClick={() => setChannelError(null)} className="text-rose-300 hover:text-white">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Channel Video Grid */}
                {channelData.videos.length > 0 ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                    {channelData.videos.map((stub) => {
                      const busy = channelResolvingVideoId === stub.videoId;
                      return (
                        <button
                          key={stub.videoId}
                          type="button"
                          disabled={busy}
                          onClick={() => void playFromCreatorChannel(stub, channelData.videos)}
                          className="group text-left bg-[#111520] border border-white/[0.07] hover:border-[#25f4ee]/50 rounded-xl overflow-hidden transition-colors flex flex-col disabled:opacity-70"
                        >
                          <div className="relative aspect-[9/16] w-full bg-[#090b10] overflow-hidden">
                            {stub.cover ? (
                              <img
                                src={stub.cover}
                                alt={stub.title || `@${prof.uniqueId}`}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <TikTokLogoMark className="w-8 h-8 opacity-60" />
                              </div>
                            )}
                            {busy && (
                              <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
                                <Loader2 className="w-6 h-6 text-[#25f4ee] animate-spin" />
                              </div>
                            )}
                            <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/85 via-black/35 to-transparent pointer-events-none" />
                            <div className="absolute bottom-2 left-2 flex items-center gap-1 text-[11px] font-semibold text-white tabular-nums">
                              <Play className="w-3 h-3 fill-white" />
                              <span>{stub.viewsLabel}</span>
                            </div>
                          </div>
                          {stub.title && !stub.title.startsWith('Video by @') && (
                            <div className="p-2.5">
                              <p className="text-xs font-medium text-slate-200 line-clamp-2 leading-snug">
                                {stub.title}
                              </p>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ) : cachedClips.length > 0 ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs text-slate-400">
                        Showing clips seen from @{prof.uniqueId}
                      </p>
                      <button
                        type="button"
                        onClick={() => void openCreatorChannel(prof.uniqueId)}
                        className="text-xs font-semibold text-[#25f4ee] hover:underline"
                      >
                        Refresh full channel
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5">
                      {cachedClips.map((vid, idx) => (
                        <button
                          key={vid.videoId}
                          type="button"
                          onClick={() => {
                            setVideos(cachedClips);
                            setActiveSearchQuery(`@${prof.uniqueId}`);
                            setSearchSourceLabel(`@${prof.uniqueId}`);
                            setInChannelQueue(true);
                            setActiveChannelHandle(null);
                            setActiveIndex(idx);
                            setViewMode('feed');
                          }}
                          className="group text-left bg-[#111520] border border-white/[0.07] hover:border-[#25f4ee]/50 rounded-xl overflow-hidden transition-colors flex flex-col"
                        >
                          <div className="relative aspect-[9/16] w-full bg-[#090b10] overflow-hidden">
                            {vid.cover && (
                              <img
                                src={vid.cover}
                                alt={vid.title}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            )}
                            <div className="absolute bottom-2 left-2 flex items-center gap-1 text-[11px] font-semibold text-white tabular-nums drop-shadow">
                              <Play className="w-3 h-3 fill-white" />
                              <span>{vid.viewsLabel}</span>
                            </div>
                          </div>
                          <div className="p-2.5">
                            <p className="text-xs text-slate-200 line-clamp-2">{vid.title}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="bg-[#111520] border border-white/[0.08] rounded-2xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-300">
                        {channelData.rateLimited
                          ? `Showing TikTok's channel preview for @${prof.uniqueId} while full video grid cools down.`
                          : `Videos for @${prof.uniqueId}`}
                      </p>
                      <button
                        type="button"
                        onClick={() => void openCreatorChannel(prof.uniqueId)}
                        className="text-xs font-semibold text-[#25f4ee] hover:underline shrink-0"
                      >
                        Retry
                      </button>
                    </div>
                    <iframe
                      src={prof.embedProfileUrl}
                      title={`@${prof.uniqueId} on TikTok`}
                      className="w-full h-[540px] border-0 bg-[#111520]"
                    />
                  </div>
                )}
              </div>
            );
          })() : null}
        </div>
      ) : loading ? (
        <div className="flex flex-col items-center justify-center py-24 gap-3 bg-[#111520] border border-white/[0.07] rounded-2xl">
          <Loader2 className="w-7 h-7 text-[#25f4ee] animate-spin" />
          <p className="text-sm text-slate-300 font-medium">Loading live TikToks...</p>
        </div>
      ) : error && activeVideos.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-6 text-center gap-3 bg-[#111520] border border-white/[0.07] rounded-2xl">
          <AlertCircle className="w-7 h-7 text-[#fe2c55]" />
          <p className="text-sm text-slate-200 max-w-md">{error}</p>
          <button
            type="button"
            onClick={() => {
              if (activeSearchQuery) void runSearch(activeSearchQuery, '0', false);
              else if (!isLibraryTab(activeTab)) void loadFeed(activeTab, '0', false);
            }}
            className="h-9 px-4 rounded-lg bg-white text-slate-950 text-xs font-bold hover:bg-slate-200 transition-colors"
          >
            Try Again
          </button>
        </div>
      ) : activeVideos.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-6 text-center gap-2 bg-[#111520] border border-white/[0.07] rounded-2xl">
          <TikTokLogoMark className="w-8 h-8 opacity-80" />
          <p className="text-sm font-semibold text-white">
            {activeTab === 'liked'
              ? 'No liked TikToks yet.'
              : activeTab === 'saved'
                ? 'No saved TikToks yet.'
                : activeTab === 'history'
                  ? 'Your TikTok watch history is empty.'
                  : activeTab === 'following'
                    ? 'No clips cached from followed creators yet.'
                    : 'No TikToks loaded yet.'}
          </p>
          <p className="text-xs text-slate-400 max-w-sm">
            {isLibraryTab(activeTab)
              ? 'Watch clips in For You or a category, tap Like, Save, or Follow, and they will stay saved here.'
              : 'Try switching categories or searching a different hashtag.'}
          </p>
          {isLibraryTab(activeTab) && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('foryou');
                setViewMode('feed');
              }}
              className="mt-2 h-9 px-4 rounded-lg bg-[#fe2c55] hover:bg-[#e52349] text-white text-xs font-bold transition-colors"
            >
              Browse For You
            </button>
          )}
        </div>
      ) : viewMode === 'grid' ? (
        /* Grid View */
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3.5">
            {activeVideos.map((video, idx) => (
              <article
                key={video.videoId}
                className="group text-left bg-[#111520] border border-white/[0.07] hover:border-white/[0.2] rounded-xl overflow-hidden transition-colors flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveIndex(idx);
                    setViewMode('feed');
                  }}
                  className="text-left w-full flex flex-col flex-1"
                >
                  <div className="relative aspect-[9/16] w-full bg-[#090b10] overflow-hidden">
                    {video.cover ? (
                      <img
                        src={video.cover}
                        alt={video.title || `@${video.author.uniqueId}`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <TikTokLogoMark className="w-8 h-8 opacity-60" />
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/80 via-black/30 to-transparent pointer-events-none" />
                    <div className="absolute bottom-2 inset-x-2 flex items-center justify-between text-[11px] font-semibold text-white tabular-nums">
                      <span className="flex items-center gap-1">
                        <Play className="w-3 h-3 fill-white" />
                        {video.viewsLabel}
                      </span>
                      {video.duration > 0 && (
                        <span className="text-slate-200">{formatDuration(video.duration)}</span>
                      )}
                    </div>
                  </div>
                  <div className="px-2.5 pt-2.5 pb-1 flex-1">
                    <p className="text-xs font-medium text-slate-100 line-clamp-2 leading-snug">
                      {video.title || `@${video.author.uniqueId}`}
                    </p>
                  </div>
                </button>
                <div className="px-2.5 pb-2.5">
                  <button
                    type="button"
                    onClick={() => void openCreatorChannel(video.author.uniqueId)}
                    className="text-[11px] text-slate-400 hover:text-[#25f4ee] truncate text-left w-fit"
                  >
                    @{video.author.uniqueId}
                  </button>
                </div>
              </article>
            ))}
          </div>

          {hasMore && (!isLibraryTab(activeTab) || activeSearchQuery) && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => {
                  if (activeSearchQuery) void runSearch(activeSearchQuery, cursor, true);
                  else if (!isLibraryTab(activeTab)) void loadFeed(activeTab, cursor, true);
                }}
                className="h-10 px-6 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.1] text-xs font-semibold text-white flex items-center gap-2 disabled:opacity-60"
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Load More TikToks</span>
              </button>
            </div>
          )}
        </div>
      ) : currentVideo ? (
        /* Single Clean Vertical Feed Stage */
        <div className="flex flex-col lg:flex-row items-center lg:items-start justify-center gap-5">
          {/* Center Column: Video Frame + Below-Frame Creator/Caption Info */}
          <div className="flex flex-col items-center w-full max-w-[480px]">
            <div
              {...reel.swipeHandlers}
              className="flex items-center justify-center gap-3 w-full overscroll-contain"
            >
              {/* Single Active 9:16 Video Frame with 1:1 Vertical Swipe Transition */}
              <div
                ref={reel.frameRef}
                className="relative w-full max-w-[390px] aspect-[9/16] max-h-[calc(100dvh-230px)] min-h-[420px] rounded-2xl overflow-hidden bg-black border border-white/[0.1] shadow-2xl select-none touch-none"
              >
                {/* Active Slide */}
                <div style={reel.activeStyle} className="absolute inset-0 bg-black">
                  {currentVideo.isPhotoPost && currentVideo.images && currentVideo.images.length > 0 ? (
                    /* Real TikTok Photo Slideshow Carousel + Background Audio */
                    <div
                      onClick={handleVideoSurfaceClick}
                      className="relative w-full h-full bg-black cursor-pointer flex items-center justify-center"
                    >
                      <img
                        src={currentVideo.images[Math.min(photoSlideIdx, currentVideo.images.length - 1)]}
                        alt={currentVideo.title || `Photo by @${currentVideo.author.uniqueId}`}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain bg-black select-none"
                      />

                      {currentVideo.playUrl && (
                        <audio
                          key={`audio-${currentVideo.videoId}`}
                          ref={audioRef}
                          src={currentVideo.playUrl}
                          autoPlay
                          loop
                          muted={isMuted}
                          onPlay={() => setIsPaused(false)}
                          onPause={() => setIsPaused(true)}
                        />
                      )}

                      {currentVideo.images.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPhotoSlideIdx((i) => Math.max(0, i - 1));
                            }}
                            disabled={photoSlideIdx <= 0}
                            aria-label="Previous photo"
                            className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center disabled:opacity-25 border border-white/15"
                          >
                            <ChevronLeft className="w-5 h-5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPhotoSlideIdx((i) => Math.min(currentVideo.images!.length - 1, i + 1));
                            }}
                            disabled={photoSlideIdx >= currentVideo.images.length - 1}
                            aria-label="Next photo"
                            className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white flex items-center justify-center disabled:opacity-25 border border-white/15"
                          >
                            <ChevronRight className="w-5 h-5" />
                          </button>
                          <div className="absolute bottom-3 inset-x-0 flex items-center justify-center gap-1.5 pointer-events-none">
                            {currentVideo.images.slice(0, 12).map((_, idx) => (
                              <span
                                key={idx}
                                className={`h-1.5 rounded-full transition-all ${
                                  idx === photoSlideIdx ? 'w-4 bg-white' : 'w-1.5 bg-white/45'
                                }`}
                              />
                            ))}
                          </div>
                        </>
                      )}

                      <div className="absolute top-3 left-3 px-2 py-0.5 rounded-md bg-black/60 text-[11px] font-semibold text-white inline-flex items-center gap-1 pointer-events-none tabular-nums">
                        <Images className="w-3 h-3" />
                        <span>{photoSlideIdx + 1}/{currentVideo.images.length}</span>
                      </div>

                      {likeFlash && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <Heart className="w-24 h-24 text-[#fe2c55] fill-[#fe2c55] drop-shadow-lg animate-ping" />
                        </div>
                      )}
                    </div>
                  ) : !useEmbedFallback && currentVideo.playUrl ? (
                    <>
                      {/* Crisp cover underlay prevents any flash of black screen while decoding */}
                      {currentVideo.cover && !hasDecodedFrame && (
                        <img
                          src={currentVideo.cover}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="pointer-events-none absolute inset-0 w-full h-full object-contain bg-black"
                        />
                      )}

                      <video
                        key={currentVideo.videoId}
                        ref={videoRef}
                        src={currentVideo.playUrl}
                        poster={currentVideo.cover || undefined}
                        autoPlay
                        playsInline
                        loop
                        muted={isMuted}
                        preload="auto"
                        onClick={handleVideoSurfaceClick}
                        onLoadedMetadata={(e) => {
                          const el = e.currentTarget;
                          el.muted = isMuted;
                          if (el.videoWidth > 0) setHasDecodedFrame(true);
                          el.play().catch(() => {});
                        }}
                        onLoadedData={(e) => {
                          if (e.currentTarget.videoWidth > 0) {
                            setHasDecodedFrame(true);
                            setIsBuffering(false);
                          }
                        }}
                        onCanPlay={(e) => {
                          if (e.currentTarget.videoWidth > 0) {
                            setHasDecodedFrame(true);
                          }
                          setIsBuffering(false);
                        }}
                        onWaiting={() => setIsBuffering(true)}
                        onPlaying={(e) => {
                          setIsBuffering(false);
                          setIsPaused(false);
                          if (e.currentTarget.videoWidth > 0) {
                            setHasDecodedFrame(true);
                          }
                        }}
                        onPause={() => setIsPaused(true)}
                        onTimeUpdate={(e) => {
                          const el = e.currentTarget;
                          if (el.videoWidth > 0 && !hasDecodedFrame) {
                            setHasDecodedFrame(true);
                          }
                          if (el.duration && Number.isFinite(el.duration)) {
                            setDurationSec(el.duration);
                            setProgress((el.currentTime / el.duration) * 100);
                          }
                        }}
                        onError={() => {
                          setUseEmbedFallback(true);
                          setIsBuffering(false);
                          setStreamNotice('Switched to TikTok player for reliable playback.');
                        }}
                        style={{ opacity: hasDecodedFrame ? 1 : 0 }}
                        className="relative w-full h-full object-contain bg-black cursor-pointer transition-opacity duration-150"
                      />

                      {/* Subtle Buffering Spinner */}
                      {isBuffering && !isPaused && !reel.isSwiping && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/20">
                          <Loader2 className="w-9 h-9 text-white/90 animate-spin" />
                        </div>
                      )}

                      {/* Paused Play Indicator (ONLY shown while paused) */}
                      {isPaused && !reel.isSwiping && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
                          <div className="w-16 h-16 rounded-full bg-black/60 border border-white/25 flex items-center justify-center backdrop-blur-sm">
                            <Play className="w-7 h-7 text-white fill-white ml-1" />
                          </div>
                        </div>
                      )}

                      {/* Double-tap Like Heart Flash */}
                      {likeFlash && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <Heart className="w-24 h-24 text-[#fe2c55] fill-[#fe2c55] drop-shadow-lg animate-ping" />
                        </div>
                      )}

                      {/* Thin Bottom Scrubber Bar */}
                      <div
                        onClick={handleSeek}
                        role="slider"
                        aria-label="Video progress"
                        aria-valuemin={0}
                        aria-valuemax={Math.round(durationSec || 0)}
                        aria-valuenow={Math.round(((durationSec || 0) * progress) / 100)}
                        tabIndex={-1}
                        className="absolute inset-x-0 bottom-0 h-4 flex items-end cursor-pointer group/bar"
                      >
                        <div className="w-full h-1 group-hover/bar:h-1.5 bg-white/25 transition-all">
                          <div
                            className="h-full bg-[#fe2c55] transition-[width] duration-100"
                            style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <iframe
                      key={`embed-${currentVideo.videoId}`}
                      src={buildTikTokEmbedUrl(currentVideo.videoId, { loop: true })}
                      title={currentVideo.title || `TikTok by @${currentVideo.author.uniqueId}`}
                      allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
                      allowFullScreen
                      className="w-full h-full border-0 bg-black"
                    />
                  )}
                </div>

                {/* Incoming Slide Preview — ONLY mounted during active drag or slide animation */}
                {reel.isSwiping &&
                  reel.pendingIndex !== null &&
                  activeVideos[reel.pendingIndex] && (() => {
                    const nextItem = activeVideos[reel.pendingIndex];
                    return (
                      <div
                        style={reel.incomingStyle}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-black flex flex-col justify-end overflow-hidden"
                      >
                        {nextItem.cover ? (
                          <img
                            src={nextItem.cover}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain bg-black"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center bg-[#090b10]">
                            <TikTokLogoMark className="w-12 h-12 opacity-60" />
                          </div>
                        )}
                        <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-4 flex flex-col justify-end gap-0.5">
                          <span className="text-xs font-bold text-white truncate">
                            @{nextItem.author.uniqueId}
                          </span>
                          {nextItem.title && (
                            <span className="text-xs text-slate-200 line-clamp-2 leading-snug">
                              {nextItem.title}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })()}
              </div>

              {/* Right Vertical Action Rail */}
              <div className="flex flex-col items-center gap-3 shrink-0">
                {/* Creator Avatar + Quick Follow (click avatar to open channel!) */}
                <div className="relative mb-1">
                  <button
                    type="button"
                    onClick={() => void openCreatorChannel(currentVideo.author.uniqueId)}
                    title={`Visit @${currentVideo.author.uniqueId}'s channel`}
                    aria-label={`Visit @${currentVideo.author.uniqueId}'s channel`}
                    className="block rounded-full focus:outline-none hover:ring-2 hover:ring-[#25f4ee]/60 transition-all"
                  >
                    <SafeAvatar
                      src={currentVideo.author.avatar}
                      alt={currentVideo.author.nickname}
                      className="w-11 h-11 rounded-full border border-white/20"
                    />
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleFollow(currentVideo)}
                    title={isFollowed ? `Unfollow @${currentVideo.author.uniqueId}` : `Follow @${currentVideo.author.uniqueId}`}
                    aria-label={isFollowed ? 'Unfollow creator' : 'Follow creator'}
                    className={`absolute -bottom-2 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full flex items-center justify-center border border-[#090b10] transition-colors ${
                      isFollowed ? 'bg-[#25f4ee] text-slate-950' : 'bg-[#fe2c55] text-white'
                    }`}
                  >
                    {isFollowed ? <Check className="w-3 h-3 stroke-[3]" /> : <UserPlus className="w-3 h-3" />}
                  </button>
                </div>

                {/* Like */}
                <button
                  type="button"
                  onClick={() => toggleLike(currentVideo)}
                  aria-label="Like video"
                  className="flex flex-col items-center gap-0.5 group min-w-[44px]"
                >
                  <div
                    className={`w-11 h-11 rounded-full flex items-center justify-center border transition-colors ${
                      isLiked
                        ? 'bg-[#fe2c55]/20 border-[#fe2c55]/60 text-[#fe2c55]'
                        : 'bg-[#111520] border-white/[0.1] text-white group-hover:bg-white/[0.1]'
                    }`}
                  >
                    <Heart className={`w-5 h-5 ${isLiked ? 'fill-current' : ''}`} />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
                    {displayedLikes}
                  </span>
                </button>

                {/* Comments */}
                <button
                  type="button"
                  onClick={toggleComments}
                  aria-label="Comments"
                  className="flex flex-col items-center gap-0.5 group min-w-[44px]"
                >
                  <div
                    className={`w-11 h-11 rounded-full flex items-center justify-center border transition-colors ${
                      commentsOpen
                        ? 'bg-[#25f4ee]/20 border-[#25f4ee]/50 text-[#25f4ee]'
                        : 'bg-[#111520] border-white/[0.1] text-white group-hover:bg-white/[0.1]'
                    }`}
                  >
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
                    {currentVideo.commentsLabel}
                  </span>
                </button>

                {/* Save / Bookmark */}
                <button
                  type="button"
                  onClick={() => toggleSave(currentVideo)}
                  aria-label="Save video"
                  className="flex flex-col items-center gap-0.5 group min-w-[44px]"
                >
                  <div
                    className={`w-11 h-11 rounded-full flex items-center justify-center border transition-colors ${
                      isSaved
                        ? 'bg-amber-400/20 border-amber-400/50 text-amber-300'
                        : 'bg-[#111520] border-white/[0.1] text-white group-hover:bg-white/[0.1]'
                    }`}
                  >
                    <Bookmark className={`w-5 h-5 ${isSaved ? 'fill-current' : ''}`} />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
                    {currentVideo.savesLabel}
                  </span>
                </button>

                {/* Mute / Unmute */}
                {!useEmbedFallback && (
                  <button
                    type="button"
                    onClick={() => setIsMuted((m) => !m)}
                    title={isMuted ? 'Unmute (M)' : 'Mute (M)'}
                    aria-label={isMuted ? 'Unmute' : 'Mute'}
                    className="w-11 h-11 rounded-full bg-[#111520] hover:bg-white/[0.1] border border-white/[0.1] text-white flex items-center justify-center transition-colors"
                  >
                    {isMuted ? <VolumeX className="w-5 h-5 text-[#fe2c55]" /> : <Volume2 className="w-5 h-5 text-[#25f4ee]" />}
                  </button>
                )}

                {/* Copy / Share */}
                <button
                  type="button"
                  onClick={() => void handleCopyLink(currentVideo)}
                  title="Copy TikTok link"
                  aria-label="Copy link"
                  className="w-11 h-11 rounded-full bg-[#111520] hover:bg-white/[0.1] border border-white/[0.1] text-white flex items-center justify-center transition-colors"
                >
                  {copiedId === currentVideo.videoId ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Share2 className="w-4 h-4" />
                  )}
                </button>

                {/* Open on TikTok */}
                <a
                  href={currentVideo.canonicalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Open on TikTok"
                  aria-label="Open on TikTok"
                  className="w-11 h-11 rounded-full bg-[#111520] hover:bg-white/[0.1] border border-white/[0.1] text-slate-300 hover:text-white flex items-center justify-center transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                </a>

                {/* Prev / Next Navigation */}
                <div className="pt-1 flex flex-col items-center gap-1.5 border-t border-white/[0.08] w-full">
                  <button
                    type="button"
                    disabled={activeIndex === 0}
                    onClick={goPrev}
                    title="Previous (Up arrow)"
                    aria-label="Previous TikTok"
                    className="w-11 h-11 rounded-full bg-[#111520] hover:bg-white/[0.1] border border-white/[0.1] text-white flex items-center justify-center disabled:opacity-35 transition-colors"
                  >
                    <ChevronUp className="w-5 h-5" />
                  </button>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {activeIndex + 1}/{activeVideos.length}
                  </span>
                  <button
                    type="button"
                    disabled={activeIndex >= activeVideos.length - 1 && !hasMore}
                    onClick={goNext}
                    title="Next (Down arrow)"
                    aria-label="Next TikTok"
                    className="w-11 h-11 rounded-full bg-[#111520] hover:bg-white/[0.1] border border-white/[0.1] text-white flex items-center justify-center disabled:opacity-35 transition-colors"
                  >
                    {loadingMore && activeIndex >= activeVideos.length - 1 ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ChevronDown className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Clean Below-Frame Creator, Caption, Music & Stats */}
            <div className="mt-3 w-full bg-[#111520] border border-white/[0.07] rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => void openCreatorChannel(currentVideo.author.uniqueId)}
                  className="flex items-center gap-2.5 min-w-0 text-left group"
                >
                  <SafeAvatar
                    src={currentVideo.author.avatar}
                    alt={currentVideo.author.nickname}
                    className="w-9 h-9 rounded-full shrink-0 group-hover:ring-2 group-hover:ring-[#25f4ee]/60 transition-all"
                  />
                  <div className="min-w-0 leading-tight">
                    <div className="flex items-center gap-1">
                      <span className="text-sm font-bold text-white truncate group-hover:text-[#25f4ee] transition-colors">
                        @{currentVideo.author.uniqueId}
                      </span>
                      {currentVideo.author.verified && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#25f4ee] shrink-0" />
                      )}
                    </div>
                    <p className="text-xs text-slate-400 truncate">
                      {currentVideo.author.nickname}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => toggleFollow(currentVideo)}
                  className={`h-8 px-3 rounded-lg text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors ${
                    isFollowed
                      ? 'bg-white/[0.08] text-slate-200 hover:bg-white/[0.14]'
                      : 'bg-[#fe2c55] text-white hover:bg-[#e52349]'
                  }`}
                >
                  {isFollowed ? <UserCheck className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
                  <span>{isFollowed ? 'Following' : 'Follow'}</span>
                </button>
              </div>

              {currentVideo.title && (
                <p className="text-sm text-slate-200 leading-snug break-words">
                  {currentVideo.title}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06] text-xs text-slate-400">
                <div className="flex items-center gap-1.5 min-w-0 max-w-[65%]">
                  <Music2 className="w-3.5 h-3.5 text-[#25f4ee] shrink-0" />
                  <span className="truncate">
                    {currentVideo.music
                      ? `${currentVideo.music.title}${currentVideo.music.author ? ` — ${currentVideo.music.author}` : ''}`
                      : 'Original sound'}
                  </span>
                </div>
                <div className="flex items-center gap-2 tabular-nums whitespace-nowrap">
                  <span>{currentVideo.viewsLabel} views</span>
                  {currentVideo.publishedAgo && <span>· {currentVideo.publishedAgo}</span>}
                </div>
              </div>

              {!useEmbedFallback && currentVideo.playUrl && !currentVideo.isPhotoPost && (
                <div className="flex items-center justify-between text-[11px] text-slate-500 pt-0.5">
                  <span>Tap video to pause · Double-tap to like · M mute · ↑/↓ navigate</span>
                  <button
                    type="button"
                    onClick={() => {
                      setUseEmbedFallback(true);
                      setStreamNotice('Playing via TikTok embed');
                    }}
                    className="text-slate-400 hover:text-white underline underline-offset-2 shrink-0 ml-2"
                  >
                    Use embed player
                  </button>
                </div>
              )}
              {useEmbedFallback && currentVideo.playUrl && !currentVideo.isPhotoPost && (
                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-0.5">
                  <span>{streamNotice || 'Playing via TikTok embed'}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setUseEmbedFallback(false);
                      setHasDecodedFrame(false);
                      setIsBuffering(true);
                      setStreamNotice(null);
                    }}
                    className="text-[#25f4ee] hover:underline shrink-0 ml-2"
                  >
                    Retry direct stream
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Side Comments Drawer */}
          {commentsOpen && (
            <aside className="w-full lg:w-[380px] max-h-[680px] bg-[#111520] border border-white/[0.08] rounded-2xl flex flex-col overflow-hidden shrink-0">
              <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-[#25f4ee]" />
                  <h2 className="text-sm font-bold text-white">
                    Comments{' '}
                    <span className="text-slate-400 font-mono text-xs tabular-nums">
                      ({formatCompact(commentsTotal || currentVideo.commentCount)})
                    </span>
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setCommentsOpen(false)}
                  aria-label="Close comments"
                  className="text-slate-400 hover:text-white p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {commentsLoading && comments.length === 0 ? (
                  <div className="py-12 flex flex-col items-center gap-2 text-slate-400">
                    <Loader2 className="w-5 h-5 animate-spin text-[#25f4ee]" />
                    <span className="text-xs">Loading live comments...</span>
                  </div>
                ) : commentsError && comments.length === 0 ? (
                  <div className="py-8 text-center space-y-2">
                    <p className="text-xs text-slate-300">{commentsError}</p>
                    <button
                      type="button"
                      onClick={() => void loadComments(currentVideo, '0', false)}
                      className="text-xs font-semibold text-[#25f4ee] hover:underline"
                    >
                      Retry
                    </button>
                  </div>
                ) : comments.length === 0 ? (
                  <p className="py-10 text-center text-xs text-slate-400">
                    No comments returned for this TikTok.
                  </p>
                ) : (
                  <>
                    {comments.map((comment) => (
                      <div key={comment.commentId} className="flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => void openCreatorChannel(comment.user.uniqueId)}
                          title={`Visit @${comment.user.uniqueId}`}
                          className="shrink-0 mt-0.5 rounded-full focus:outline-none hover:ring-2 hover:ring-[#25f4ee]/60"
                        >
                          <SafeAvatar
                            src={comment.user.avatar}
                            alt={comment.user.nickname}
                            className="w-8 h-8 rounded-full"
                          />
                        </button>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => void openCreatorChannel(comment.user.uniqueId)}
                              className="text-xs font-bold text-slate-100 hover:text-[#25f4ee] truncate"
                            >
                              {comment.user.nickname}
                            </button>
                            {comment.user.verified && (
                              <CheckCircle2 className="w-3 h-3 text-[#25f4ee] shrink-0" />
                            )}
                            {comment.publishedAgo && (
                              <span className="text-[11px] text-slate-500">
                                {comment.publishedAgo}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-200 leading-relaxed break-words">
                            {comment.text}
                          </p>
                          <div className="flex items-center gap-3 text-[11px] text-slate-500 tabular-nums pt-0.5">
                            <span className="flex items-center gap-1">
                              <Heart className="w-3 h-3" />
                              {comment.likesLabel}
                            </span>
                            {comment.replyCount > 0 && (
                              <span>{comment.replyCount} replies</span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}

                    {commentsHasMore && (
                      <button
                        type="button"
                        disabled={commentsLoading}
                        onClick={() => void loadComments(currentVideo, commentsCursor, true)}
                        className="w-full h-9 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs font-semibold text-slate-200 flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        {commentsLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>Load more comments</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </aside>
          )}
        </div>
      ) : null}
    </section>
  );
};
