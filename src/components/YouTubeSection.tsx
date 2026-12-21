import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { encodeProxyTargetPath } from '../utils/proxyPathCodec';
import {
  Search,
  X,
  ArrowLeft,
  ThumbsUp,
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  Repeat,
  Maximize2,
  Minimize2,
  SkipForward,
  CheckCircle2,
  MessageSquare,
  ChevronDown,
  ChevronUp,
  Trash2,
  Play,
  Loader2,
  AlertCircle,
  Tv,
  History,
  Flame,
  Gamepad2,
  Music,
  Radio,
  Trophy,
  Cpu,
  Newspaper,
  Film,
  Users,
  Volume2,
  VolumeX,
  Share2,
} from 'lucide-react';
import { buildYouTubeEmbedUrl, parseVideoLink } from '../utils/videoLinkParser';
import { useVerticalReelSwipe } from '../hooks/useVerticalReelSwipe';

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

type LibraryTab = 'subscriptions' | 'history' | 'watch-later' | 'liked';
type ActiveCategoryOrTab = YouTubeFeedCategory | LibraryTab;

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

interface SubscribedChannel {
  channelId: string;
  name: string;
  avatar: string;
  handle?: string;
}

const YT_HISTORY_KEY = 'studymath_yt_history_v1';
const YT_WATCH_LATER_KEY = 'studymath_yt_watch_later_v1';
const YT_LIKED_KEY = 'studymath_yt_liked_v1';
const YT_SUBS_KEY = 'studymath_yt_subs_v1';

const FEED_TABS: Array<{
  id: ActiveCategoryOrTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'feed' | 'library';
}> = [
  { id: 'all', label: 'Home', icon: Flame, group: 'feed' },
  { id: 'gaming', label: 'Gaming', icon: Gamepad2, group: 'feed' },
  { id: 'music', label: 'Music', icon: Music, group: 'feed' },
  { id: 'live', label: 'Live', icon: Radio, group: 'feed' },
  { id: 'sports', label: 'Sports', icon: Trophy, group: 'feed' },
  { id: 'tech', label: 'Tech', icon: Cpu, group: 'feed' },
  { id: 'news', label: 'News', icon: Newspaper, group: 'feed' },
  { id: 'shorts', label: 'Shorts', icon: Film, group: 'feed' },
  { id: 'subscriptions', label: 'Subscriptions', icon: Users, group: 'library' },
  { id: 'history', label: 'History', icon: History, group: 'library' },
  { id: 'watch-later', label: 'Watch Later', icon: Bookmark, group: 'library' },
  { id: 'liked', label: 'Liked', icon: ThumbsUp, group: 'library' },
];

const SEARCH_FILTERS: Array<{ id: YouTubeSearchFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'videos', label: 'Videos' },
  { id: 'shorts', label: 'Shorts' },
  { id: 'live', label: 'Live' },
  { id: 'channels', label: 'Channels' },
  { id: 'recent', label: 'Recent' },
];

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
    // ignore storage quota failures
  }
}

function fallbackThumbForVideo(videoId: string): string {
  return `/api/youtube/img/p/${encodeProxyTargetPath(`https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`)}`;
}

function parseTimestampSeconds(stamp: string): number {
  const parts = stamp.split(':').map((p) => Number.parseInt(p, 10));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function YouTubeMark({ className = 'w-7 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 20" className={className} aria-hidden="true">
      <rect x="0" y="0" width="28" height="20" rx="5.5" fill="#ff0033" />
      <path d="M11.2 5.6L18.8 10L11.2 14.4V5.6Z" fill="#ffffff" />
    </svg>
  );
}

function SafeImage({
  src,
  fallbackSrc,
  alt,
  className,
  fallbackLabel,
}: {
  src: string;
  fallbackSrc?: string;
  alt: string;
  className: string;
  fallbackLabel?: string;
}) {
  const [currentSrc, setCurrentSrc] = useState(src || fallbackSrc || '');
  const [failed, setFailed] = useState(!src && !fallbackSrc);

  useEffect(() => {
    setCurrentSrc(src || fallbackSrc || '');
    setFailed(!src && !fallbackSrc);
  }, [src, fallbackSrc]);

  if (failed || !currentSrc) {
    return (
      <div
        className={`${className} bg-[#171c28] flex items-center justify-center text-slate-400 select-none`}
        aria-label={alt}
      >
        {fallbackLabel ? (
          <span className="text-xs font-bold uppercase">{fallbackLabel.slice(0, 2)}</span>
        ) : (
          <Play className="w-6 h-6 text-slate-500" />
        )}
      </div>
    );
  }

  return (
    <img
      src={currentSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      className={className}
      onError={() => {
        if (fallbackSrc && currentSrc !== fallbackSrc) {
          setCurrentSrc(fallbackSrc);
        } else {
          setFailed(true);
        }
      }}
    />
  );
}

export const YouTubeSection: React.FC = () => {
  type ViewMode = 'browse' | 'search' | 'watch' | 'channel' | 'shorts';

  const [viewMode, setViewMode] = useState<ViewMode>('browse');
  const [activeTab, setActiveTab] = useState<ActiveCategoryOrTab>('all');

  // Browse Feed State
  const [feedVideos, setFeedVideos] = useState<YouTubeVideoItem[]>([]);
  const [feedContinuation, setFeedContinuation] = useState<string | null>(null);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedLoadingMore, setFeedLoadingMore] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  // Search State
  const [searchInput, setSearchInput] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [searchFilter, setSearchFilter] = useState<YouTubeSearchFilter>('all');
  const [searchVideos, setSearchVideos] = useState<YouTubeVideoItem[]>([]);
  const [searchChannels, setSearchChannels] = useState<YouTubeChannelItem[]>([]);
  const [searchContinuation, setSearchContinuation] = useState<string | null>(null);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Autocomplete Suggestions
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [activeSuggestIdx, setActiveSuggestIdx] = useState(-1);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  // Watch State
  const [watchingItem, setWatchingItem] = useState<YouTubeVideoItem | null>(null);
  const [watchDetails, setWatchDetails] = useState<YouTubeWatchPayload | null>(null);
  const [watchLoading, setWatchLoading] = useState(false);
  const [watchError, setWatchError] = useState<string | null>(null);
  const [comments, setComments] = useState<YouTubeCommentItem[]>([]);
  const [commentsContinuation, setCommentsContinuation] = useState<string | null>(null);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsLoadingMore, setCommentsLoadingMore] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);

  // Shorts Vertical Feed Player State
  const [shortsQueue, setShortsQueue] = useState<YouTubeVideoItem[]>([]);
  const [shortsContinuation, setShortsContinuation] = useState<string | null>(null);
  const [activeShortIndex, setActiveShortIndex] = useState(0);
  const [shortsLoading, setShortsLoading] = useState(false);
  const [shortsLoadingMore, setShortsLoadingMore] = useState(false);
  const [shortsError, setShortsError] = useState<string | null>(null);
  const [shortsMuted, setShortsMuted] = useState(true);
  const [shortsCommentsOpen, setShortsCommentsOpen] = useState(false);
  const [shortsDetailsMap, setShortsDetailsMap] = useState<Record<string, YouTubeWatchPayload>>({});
  const shortIframeRef = useRef<HTMLIFrameElement>(null);

  // Player Controls
  const [noCookie, setNoCookie] = useState(false);
  const [loopVideo, setLoopVideo] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);
  const [startSeconds, setStartSeconds] = useState(0);
  const [playerNonce, setPlayerNonce] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);

  // Channel State
  const [channelData, setChannelData] = useState<YouTubeChannelPayload | null>(null);
  const [channelLoading, setChannelLoading] = useState(false);
  const [channelLoadingMore, setChannelLoadingMore] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);
  const [channelDescExpanded, setChannelDescExpanded] = useState(false);

  // Return-to view tracking
  const [previousBrowseMode, setPreviousBrowseMode] = useState<'browse' | 'search'>('browse');
  const stageTopRef = useRef<HTMLDivElement>(null);

  // Persistent User Lists
  const [historyList, setHistoryList] = useState<YouTubeVideoItem[]>(() =>
    readStoredList<YouTubeVideoItem>(YT_HISTORY_KEY)
  );
  const [watchLaterList, setWatchLaterList] = useState<YouTubeVideoItem[]>(() =>
    readStoredList<YouTubeVideoItem>(YT_WATCH_LATER_KEY)
  );
  const [likedList, setLikedList] = useState<YouTubeVideoItem[]>(() =>
    readStoredList<YouTubeVideoItem>(YT_LIKED_KEY)
  );
  const [subscriptions, setSubscriptions] = useState<SubscribedChannel[]>(() =>
    readStoredList<SubscribedChannel>(YT_SUBS_KEY)
  );

  useEffect(() => writeStoredList(YT_HISTORY_KEY, historyList), [historyList]);
  useEffect(() => writeStoredList(YT_WATCH_LATER_KEY, watchLaterList), [watchLaterList]);
  useEffect(() => writeStoredList(YT_LIKED_KEY, likedList), [likedList]);
  useEffect(() => writeStoredList(YT_SUBS_KEY, subscriptions), [subscriptions]);

  const watchLaterSet = useMemo(() => new Set(watchLaterList.map((v) => v.videoId)), [watchLaterList]);
  const likedSet = useMemo(() => new Set(likedList.map((v) => v.videoId)), [likedList]);
  const subscribedSet = useMemo(() => new Set(subscriptions.map((s) => s.channelId)), [subscriptions]);

  // Close suggestions dropdown on outside click
  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSuggestOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, []);

  // Debounced live autocomplete suggestions
  useEffect(() => {
    const q = searchInput.trim();
    if (!q || q.startsWith('http://') || q.startsWith('https://') || q.startsWith('@')) {
      setSuggestions([]);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/youtube/suggest?q=${encodeURIComponent(q)}`);
        if (!res.ok) return;
        const json = (await res.json()) as { suggestions?: string[] };
        setSuggestions(Array.isArray(json.suggestions) ? json.suggestions : []);
      } catch {
        // ignore suggest network jitter
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Load Feed / Subscriptions when activeTab changes in browse mode
  const loadBrowseFeed = useCallback(async (tab: ActiveCategoryOrTab, continuation?: string) => {
    if (tab === 'history' || tab === 'watch-later' || tab === 'liked') {
      setFeedError(null);
      setFeedLoading(false);
      return;
    }

    if (tab === 'subscriptions') {
      const currentSubs = readStoredList<SubscribedChannel>(YT_SUBS_KEY);
      if (currentSubs.length === 0) {
        setFeedVideos([]);
        setFeedContinuation(null);
        setFeedError(null);
        setFeedLoading(false);
        return;
      }
      setFeedLoading(true);
      setFeedError(null);
      try {
        const ids = currentSubs.map((s) => s.channelId).join(',');
        const res = await fetch(`/api/youtube/subscriptions?ids=${encodeURIComponent(ids)}`);
        const json = (await res.json()) as { videos?: YouTubeVideoItem[]; error?: string };
        if (!res.ok) throw new Error(json.error || 'Could not load subscriptions');
        setFeedVideos(json.videos || []);
        setFeedContinuation(null);
      } catch (err) {
        setFeedError(err instanceof Error ? err.message : 'Failed to load subscriptions.');
      } finally {
        setFeedLoading(false);
      }
      return;
    }

    if (continuation) setFeedLoadingMore(true);
    else {
      setFeedLoading(true);
      setFeedError(null);
    }

    try {
      const qs = new URLSearchParams({ category: tab });
      if (continuation) qs.set('continuation', continuation);
      const res = await fetch(`/api/youtube/feed?${qs.toString()}`);
      const json = (await res.json()) as {
        videos?: YouTubeVideoItem[];
        continuation?: string | null;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || 'Could not load YouTube feed');
      const incoming = Array.isArray(json.videos) ? json.videos : [];
      setFeedVideos((prev) => {
        if (!continuation) return incoming;
        const existing = new Set(prev.map((v) => v.videoId));
        return [...prev, ...incoming.filter((v) => !existing.has(v.videoId))];
      });
      setFeedContinuation(json.continuation || null);
    } catch (err) {
      if (!continuation) {
        setFeedError(err instanceof Error ? err.message : 'Failed to load YouTube feed.');
      }
    } finally {
      setFeedLoading(false);
      setFeedLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    loadBrowseFeed(activeTab);
  }, [activeTab, loadBrowseFeed]);

  const executeSearch = useCallback(
    async (query: string, filter: YouTubeSearchFilter, continuation?: string) => {
      const trimmed = query.trim();
      if (!trimmed && !continuation) return;

      if (continuation) setSearchLoadingMore(true);
      else {
        setSearchLoading(true);
        setSearchError(null);
        setViewMode('search');
        setPreviousBrowseMode('search');
        setSubmittedQuery(trimmed);
      }

      try {
        const qs = new URLSearchParams({ q: trimmed, filter });
        if (continuation) qs.set('continuation', continuation);
        const res = await fetch(`/api/youtube/search?${qs.toString()}`);
        const json = (await res.json()) as {
          videos?: YouTubeVideoItem[];
          channels?: YouTubeChannelItem[];
          continuation?: string | null;
          error?: string;
        };
        if (!res.ok) throw new Error(json.error || 'Search failed');

        const incomingVideos = Array.isArray(json.videos) ? json.videos : [];
        const incomingChannels = Array.isArray(json.channels) ? json.channels : [];
        setSearchVideos((prev) => {
          if (!continuation) return incomingVideos;
          const existing = new Set(prev.map((v) => v.videoId));
          return [...prev, ...incomingVideos.filter((v) => !existing.has(v.videoId))];
        });
        if (!continuation) setSearchChannels(incomingChannels);
        setSearchContinuation(json.continuation || null);
      } catch (err) {
        if (!continuation) {
          setSearchError(err instanceof Error ? err.message : 'YouTube search failed.');
        }
      } finally {
        setSearchLoading(false);
        setSearchLoadingMore(false);
      }
    },
    []
  );

  const openChannel = useCallback(
    async (channelIdOrHandle: string) => {
      const target = channelIdOrHandle.trim();
      if (!target) return;
      if (viewMode === 'browse' || viewMode === 'search') {
        setPreviousBrowseMode(viewMode);
      }
      setViewMode('channel');
      setChannelLoading(true);
      setChannelError(null);
      setChannelData(null);
      setChannelDescExpanded(false);
      stageTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

      try {
        const res = await fetch(`/api/youtube/channel?id=${encodeURIComponent(target)}`);
        const json = (await res.json()) as YouTubeChannelPayload & { error?: string };
        if (!res.ok) throw new Error(json.error || 'Could not load channel');
        setChannelData(json);
      } catch (err) {
        setChannelError(err instanceof Error ? err.message : 'Could not load YouTube channel.');
      } finally {
        setChannelLoading(false);
      }
    },
    [viewMode]
  );

  const loadMoreChannelVideos = async () => {
    if (!channelData?.channelId || !channelData.continuation || channelLoadingMore) return;
    setChannelLoadingMore(true);
    try {
      const res = await fetch(
        `/api/youtube/channel?id=${encodeURIComponent(channelData.channelId)}&continuation=${encodeURIComponent(channelData.continuation)}`
      );
      const json = (await res.json()) as YouTubeChannelPayload;
      if (res.ok && Array.isArray(json.videos)) {
        setChannelData((prev) => {
          if (!prev) return prev;
          const seen = new Set(prev.videos.map((v) => v.videoId));
          return {
            ...prev,
            videos: [...prev.videos, ...json.videos.filter((v) => !seen.has(v.videoId))],
            continuation: json.continuation || null,
          };
        });
      }
    } catch {
      // ignore load-more failure
    } finally {
      setChannelLoadingMore(false);
    }
  };

  const loadComments = useCallback(async (token: string, append: boolean) => {
    if (!token) return;
    if (append) setCommentsLoadingMore(true);
    else setCommentsLoading(true);
    try {
      const res = await fetch(`/api/youtube/comments?token=${encodeURIComponent(token)}`);
      const json = (await res.json()) as {
        comments?: YouTubeCommentItem[];
        continuation?: string | null;
      };
      if (res.ok) {
        const list = Array.isArray(json.comments) ? json.comments : [];
        setComments((prev) => (append ? [...prev, ...list] : list));
        setCommentsContinuation(json.continuation || null);
      }
    } catch {
      // comments optional; keep player working
    } finally {
      setCommentsLoading(false);
      setCommentsLoadingMore(false);
    }
  }, []);

  const sendShortCommand = useCallback((func: 'mute' | 'unMute' | 'playVideo' | 'pauseVideo') => {
    try {
      shortIframeRef.current?.contentWindow?.postMessage(
        JSON.stringify({ event: 'command', func, args: [] }),
        '*'
      );
    } catch {
      // ignore cross-origin postMessage timing edge cases
    }
  }, []);

  const openShortsFeed = useCallback(
    async (seedList?: YouTubeVideoItem[], startIndex = 0) => {
      if (viewMode === 'browse' || viewMode === 'search') {
        setPreviousBrowseMode(viewMode);
      }
      setViewMode('shorts');
      setShortsCommentsOpen(false);
      setShortsMuted(true);
      setComments([]);
      setCommentsContinuation(null);
      setShortsError(null);

      if (seedList && seedList.length > 0) {
        setShortsQueue(seedList);
        setActiveShortIndex(Math.max(0, Math.min(startIndex, seedList.length - 1)));
        // Background-fill extra Shorts if seed only has a few
        if (seedList.length < 6) {
          try {
            const res = await fetch('/api/youtube/feed?category=shorts');
            const json = (await res.json()) as { videos?: YouTubeVideoItem[]; continuation?: string | null };
            if (res.ok && Array.isArray(json.videos)) {
              setShortsQueue((prev) => {
                const seen = new Set(prev.map((v) => v.videoId));
                return [...prev, ...json.videos!.filter((v) => !seen.has(v.videoId))];
              });
              setShortsContinuation(json.continuation || null);
            }
          } catch {
            // keep seed shorts playing
          }
        }
        return;
      }

      setShortsLoading(true);
      setActiveShortIndex(0);
      try {
        const res = await fetch('/api/youtube/feed?category=shorts');
        const json = (await res.json()) as {
          videos?: YouTubeVideoItem[];
          continuation?: string | null;
          error?: string;
        };
        if (!res.ok) throw new Error(json.error || 'Could not load YouTube Shorts');
        const list = Array.isArray(json.videos) ? json.videos : [];
        setShortsQueue(list);
        setShortsContinuation(json.continuation || null);
      } catch (err) {
        setShortsError(err instanceof Error ? err.message : 'Failed to load YouTube Shorts.');
      } finally {
        setShortsLoading(false);
      }
    },
    [viewMode]
  );

  const loadMoreShorts = useCallback(async () => {
    if (!shortsContinuation || shortsLoadingMore) return;
    setShortsLoadingMore(true);
    try {
      const res = await fetch(
        `/api/youtube/feed?category=shorts&continuation=${encodeURIComponent(shortsContinuation)}`
      );
      const json = (await res.json()) as {
        videos?: YouTubeVideoItem[];
        continuation?: string | null;
      };
      if (res.ok && Array.isArray(json.videos)) {
        setShortsQueue((prev) => {
          const seen = new Set(prev.map((v) => v.videoId));
          return [...prev, ...json.videos!.filter((v) => !seen.has(v.videoId))];
        });
        setShortsContinuation(json.continuation || null);
      }
    } catch {
      // ignore load-more failure
    } finally {
      setShortsLoadingMore(false);
    }
  }, [shortsContinuation, shortsLoadingMore]);

  const commitShortIndex = useCallback(
    (nextIdx: number) => {
      if (shortsQueue.length === 0) return;
      const clamped = Math.max(0, Math.min(nextIdx, shortsQueue.length - 1));
      if (clamped !== activeShortIndex) {
        setShortsMuted(true);
      }
      setActiveShortIndex(clamped);
    },
    [shortsQueue.length, activeShortIndex]
  );

  const shortsReel = useVerticalReelSwipe({
    activeIndex: activeShortIndex,
    totalItems: shortsQueue.length,
    onChangeIndex: commitShortIndex,
    disabled: viewMode !== 'shorts' || shortsCommentsOpen || shortsQueue.length === 0,
  });

  // Preload adjacent Shorts thumbnails so the incoming Short glides in instantly on swipe
  useEffect(() => {
    if (viewMode !== 'shorts') return;
    const nextShort = shortsQueue[activeShortIndex + 1];
    const prevShort = shortsQueue[activeShortIndex - 1];
    [nextShort, prevShort].forEach((item) => {
      if (!item) return;
      const src = item.thumbnail || fallbackThumbForVideo(item.videoId);
      if (!src) return;
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      img.src = src;
    });
  }, [viewMode, activeShortIndex, shortsQueue]);

  const jumpToShortIndex = useCallback(
    (idx: number) => {
      if (shortsQueue.length === 0) return;
      const clamped = Math.max(0, Math.min(idx, shortsQueue.length - 1));
      if (clamped === activeShortIndex + 1) {
        shortsReel.triggerSlide(1);
        return;
      }
      if (clamped === activeShortIndex - 1) {
        shortsReel.triggerSlide(-1);
        return;
      }
      commitShortIndex(clamped);
    },
    [shortsQueue.length, activeShortIndex, shortsReel, commitShortIndex]
  );

  // Keyboard navigation (Up/Down/J/K) inside vertical Shorts feed
  useEffect(() => {
    if (viewMode !== 'shorts') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowDown' || e.key.toLowerCase() === 'j') {
        e.preventDefault();
        jumpToShortIndex(activeShortIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        jumpToShortIndex(activeShortIndex - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode, activeShortIndex, jumpToShortIndex]);

  // Fetch creator metadata, likes, & comments for the currently active Short & auto-load more near bottom
  const activeShort = viewMode === 'shorts' ? shortsQueue[activeShortIndex] || null : null;
  useEffect(() => {
    if (viewMode !== 'shorts' || !activeShort) return;
    let cancelled = false;

    setHistoryList((prev) =>
      [activeShort, ...prev.filter((v) => v.videoId !== activeShort.videoId)].slice(0, 40)
    );

    if (activeShortIndex >= shortsQueue.length - 3 && shortsContinuation) {
      void loadMoreShorts();
    }

    const existing = shortsDetailsMap[activeShort.videoId];
    if (existing) {
      if (shortsCommentsOpen && existing.commentsToken) {
        setComments([]);
        setCommentsContinuation(null);
        void loadComments(existing.commentsToken, false);
      }
      return;
    }

    (async () => {
      try {
        const res = await fetch(`/api/youtube/watch?v=${encodeURIComponent(activeShort.videoId)}`);
        const json = (await res.json()) as YouTubeWatchPayload;
        if (!cancelled && res.ok) {
          setShortsDetailsMap((prev) => ({ ...prev, [activeShort.videoId]: json }));
          if (shortsCommentsOpen && json.commentsToken) {
            setComments([]);
            setCommentsContinuation(null);
            void loadComments(json.commentsToken, false);
          }
        }
      } catch {
        // optional enrichment
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    viewMode,
    activeShort,
    activeShortIndex,
    shortsQueue.length,
    shortsContinuation,
    loadMoreShorts,
    shortsDetailsMap,
    shortsCommentsOpen,
    loadComments,
  ]);

  const openVideo = useCallback(
    async (video: YouTubeVideoItem, initialStart = 0) => {
      if (video.isShort && initialStart === 0) {
        const sourceList =
          viewMode === 'search'
            ? searchVideos.filter((v) => v.isShort)
            : feedVideos.filter((v) => v.isShort);
        const seed = sourceList.some((v) => v.videoId === video.videoId)
          ? sourceList
          : [video, ...sourceList];
        const idx = Math.max(
          0,
          seed.findIndex((v) => v.videoId === video.videoId)
        );
        void openShortsFeed(seed, idx);
        return;
      }

      if (viewMode === 'browse' || viewMode === 'search') {
        setPreviousBrowseMode(viewMode);
      }
      setViewMode('watch');
      setWatchingItem(video);
      setWatchDetails(null);
      setWatchError(null);
      setWatchLoading(true);
      setComments([]);
      setCommentsContinuation(null);
      setDescExpanded(false);
      setStartSeconds(initialStart);
      setPlayerNonce((n) => n + 1);
      setCopiedLink(false);
      stageTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });

      setHistoryList((prev) => [video, ...prev.filter((v) => v.videoId !== video.videoId)].slice(0, 40));

      try {
        const res = await fetch(`/api/youtube/watch?v=${encodeURIComponent(video.videoId)}`);
        const json = (await res.json()) as YouTubeWatchPayload & { error?: string };
        if (!res.ok) throw new Error(json.error || 'Could not load video details');
        setWatchDetails(json);

        // Enrich history item with accurate channel & title
        setHistoryList((prev) =>
          prev.map((h) =>
            h.videoId === video.videoId
              ? {
                  ...h,
                  title: json.title || h.title,
                  channelName: json.channel.name || h.channelName,
                  channelId: json.channel.channelId || h.channelId,
                  channelAvatar: json.channel.avatar || h.channelAvatar,
                  views: json.views || h.views,
                  published: json.publishDate || h.published,
                }
              : h
          )
        );

        if (json.commentsToken) {
          void loadComments(json.commentsToken, false);
        }
      } catch (err) {
        setWatchError(err instanceof Error ? err.message : 'Failed to load video metadata.');
      } finally {
        setWatchLoading(false);
      }
    },
    [feedVideos, loadComments, openShortsFeed, searchVideos, viewMode]
  );

  const handleSearchSubmit = (rawQuery?: string) => {
    const raw = (rawQuery ?? searchInput).trim();
    setSuggestOpen(false);
    setActiveSuggestIdx(-1);
    if (!raw) return;

    // 1. Direct YouTube video / Shorts URL
    const parsedLink = parseVideoLink(raw);
    if (parsedLink && parsedLink.platform === 'youtube' && parsedLink.kind !== 'playlist') {
      void openVideo(
        {
          videoId: parsedLink.id,
          title: 'Loading video...',
          channelName: 'YouTube',
          channelId: '',
          channelAvatar: '',
          thumbnail: fallbackThumbForVideo(parsedLink.id),
          duration: parsedLink.kind === 'short' ? 'SHORTS' : '',
          views: '',
          published: '',
          isLive: false,
          isShort: parsedLink.kind === 'short',
          verified: false,
        },
        parsedLink.startSeconds || 0
      );
      return;
    }

    // 2. Direct @handle or youtube.com/@handle or UC... channel ID
    const ytChannelUrlMatch = raw.match(/youtube\.com\/(@[a-zA-Z0-9._-]{2,50}|channel\/(UC[a-zA-Z0-9_-]{20,30}))/i);
    if (ytChannelUrlMatch) {
      const target = ytChannelUrlMatch[2] || ytChannelUrlMatch[1];
      void openChannel(target);
      return;
    }
    if (/^@[a-zA-Z0-9._-]{2,50}$/.test(raw) || /^UC[a-zA-Z0-9_-]{20,30}$/.test(raw)) {
      void openChannel(raw);
      return;
    }

    // 3. Normal live YouTube search
    setSearchInput(raw);
    void executeSearch(raw, searchFilter);
  };

  const toggleWatchLater = (video: YouTubeVideoItem) => {
    setWatchLaterList((prev) =>
      prev.some((v) => v.videoId === video.videoId)
        ? prev.filter((v) => v.videoId !== video.videoId)
        : [video, ...prev].slice(0, 60)
    );
  };

  const toggleLiked = (video: YouTubeVideoItem) => {
    setLikedList((prev) =>
      prev.some((v) => v.videoId === video.videoId)
        ? prev.filter((v) => v.videoId !== video.videoId)
        : [video, ...prev].slice(0, 60)
    );
  };

  const toggleSubscribe = (ch: { channelId: string; name: string; avatar: string; handle?: string }) => {
    if (!ch.channelId) return;
    setSubscriptions((prev) =>
      prev.some((s) => s.channelId === ch.channelId)
        ? prev.filter((s) => s.channelId !== ch.channelId)
        : [ch, ...prev]
    );
  };

  const handleCopyWatchUrl = async (videoId: string) => {
    try {
      await navigator.clipboard.writeText(`https://www.youtube.com/watch?v=${videoId}`);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const renderDescriptionWithTimestamps = (text: string) => {
    const lines = text.split('\n');
    const stampRegex = /\b(\d{1,2}:\d{2}(?::\d{2})?)\b/g;
    return lines.map((line, lineIdx) => {
      const parts: React.ReactNode[] = [];
      let lastIndex = 0;
      let match: RegExpExecArray | null;
      stampRegex.lastIndex = 0;
      while ((match = stampRegex.exec(line)) !== null) {
        if (match.index > lastIndex) {
          parts.push(line.slice(lastIndex, match.index));
        }
        const stamp = match[1];
        const secs = parseTimestampSeconds(stamp);
        parts.push(
          <button
            key={`${lineIdx}-${match.index}`}
            type="button"
            onClick={() => {
              setStartSeconds(secs);
              setPlayerNonce((n) => n + 1);
            }}
            className="text-sky-400 hover:text-sky-300 font-mono tabular-nums underline-offset-2 hover:underline"
          >
            {stamp}
          </button>
        );
        lastIndex = match.index + stamp.length;
      }
      if (lastIndex < line.length) {
        parts.push(line.slice(lastIndex));
      }
      return (
        <React.Fragment key={lineIdx}>
          {parts.length > 0 ? parts : ' '}
          {lineIdx < lines.length - 1 && <br />}
        </React.Fragment>
      );
    });
  };

  const activeLibraryVideos = useMemo(() => {
    if (activeTab === 'history') return historyList;
    if (activeTab === 'watch-later') return watchLaterList;
    if (activeTab === 'liked') return likedList;
    return feedVideos;
  }, [activeTab, feedVideos, historyList, likedList, watchLaterList]);

  const activeEmbedUrl = watchingItem
    ? buildYouTubeEmbedUrl(watchingItem.videoId, {
        noCookie,
        startSeconds,
        loop: loopVideo,
      })
    : '';

  const renderVideoCard = (video: YouTubeVideoItem, opts?: { hideChannelRow?: boolean }) => {
    const saved = watchLaterSet.has(video.videoId);
    const metaParts = [video.views, video.published].filter(Boolean);

    return (
      <article key={video.videoId} className="group flex flex-col gap-2.5">
        <div
          className={`relative w-full overflow-hidden rounded-xl bg-[#111520] border border-white/[0.06] ${
            video.isShort ? 'aspect-[9/16]' : 'aspect-video'
          }`}
        >
          <button
            type="button"
            onClick={() => openVideo(video)}
            className="block w-full h-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            aria-label={`Play ${video.title}`}
          >
            <SafeImage
              src={video.thumbnail || fallbackThumbForVideo(video.videoId)}
              fallbackSrc={fallbackThumbForVideo(video.videoId)}
              alt={video.title}
              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
            />
          </button>

          {video.duration && (
            <span
              className={`pointer-events-none absolute bottom-2 right-2 px-1.5 py-0.5 rounded text-[11px] font-semibold font-mono tabular-nums ${
                video.isLive
                  ? 'bg-red-600 text-white'
                  : 'bg-black/85 text-white'
              }`}
            >
              {video.duration}
            </span>
          )}

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleWatchLater(video);
            }}
            title={saved ? 'Remove from Watch Later' : 'Save to Watch Later'}
            aria-label={saved ? 'Remove from Watch Later' : 'Save to Watch Later'}
            className={`absolute top-2 right-2 h-8 w-8 rounded-lg flex items-center justify-center transition-opacity ${
              saved
                ? 'bg-red-600 text-white opacity-100'
                : 'bg-black/80 text-slate-200 hover:text-white opacity-0 group-hover:opacity-100 focus:opacity-100'
            }`}
          >
            {saved ? <Check className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
          </button>
        </div>

        <div className="flex items-start gap-2.5 px-0.5">
          {!opts?.hideChannelRow && (
            <button
              type="button"
              onClick={() => {
                if (video.channelId) void openChannel(video.channelId);
                else void openVideo(video);
              }}
              aria-label={`Open channel ${video.channelName}`}
              className="w-9 h-9 rounded-full overflow-hidden bg-[#181e2c] border border-white/[0.08] shrink-0 mt-0.5 hover:border-white/30 transition-colors"
            >
              <SafeImage
                src={video.channelAvatar}
                alt={video.channelName}
                fallbackLabel={video.channelName}
                className="w-full h-full object-cover"
              />
            </button>
          )}

          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => openVideo(video)}
              className="text-left block w-full focus:outline-none"
            >
              <h3 className="text-[14px] font-semibold leading-snug text-white line-clamp-2 group-hover:text-red-400 transition-colors">
                {video.title}
              </h3>
            </button>

            {!opts?.hideChannelRow && (
              <button
                type="button"
                onClick={() => {
                  if (video.channelId) void openChannel(video.channelId);
                  else void openVideo(video);
                }}
                className="mt-1 flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200 transition-colors max-w-full"
              >
                <span className="truncate">{video.channelName}</span>
                {video.verified && <CheckCircle2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
              </button>
            )}

            {metaParts.length > 0 && (
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums truncate">
                {metaParts.join(' · ')}
              </p>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <section ref={stageTopRef} className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5 space-y-5">
      {/* Top YouTube Search & Brand Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setViewMode('browse');
              setActiveTab('all');
              setPreviousBrowseMode('browse');
            }}
            className="flex items-center gap-2.5 text-left group focus:outline-none"
          >
            <YouTubeMark className="w-8 h-[22px] shrink-0" />
            <span className="text-xl font-extrabold tracking-tight text-white group-hover:text-red-400 transition-colors">
              YouTube
            </span>
          </button>

          {viewMode !== 'browse' && (
            <button
              type="button"
              onClick={() => setViewMode(previousBrowseMode)}
              className="h-9 px-3 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.08] text-xs font-semibold text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{previousBrowseMode === 'search' ? 'Results' : 'Feed'}</span>
            </button>
          )}
        </div>

        {/* Search + Live Autocomplete */}
        <div ref={searchBoxRef} className="relative flex-1 max-w-2xl">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSearchSubmit(activeSuggestIdx >= 0 ? suggestions[activeSuggestIdx] : undefined);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onFocus={() => setSuggestOpen(true)}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setSuggestOpen(true);
                  setActiveSuggestIdx(-1);
                }}
                onKeyDown={(e) => {
                  if (!suggestOpen || suggestions.length === 0) return;
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setActiveSuggestIdx((i) => Math.min(i + 1, suggestions.length - 1));
                  } else if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setActiveSuggestIdx((i) => Math.max(i - 1, -1));
                  } else if (e.key === 'Escape') {
                    setSuggestOpen(false);
                  }
                }}
                placeholder="Search YouTube, paste a video link, or enter @channel"
                aria-label="Search YouTube"
                className="w-full h-10 pl-10 pr-9 rounded-lg bg-[#111520] border border-white/[0.1] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-red-500"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setSuggestions([]);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="submit"
              className="h-10 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-xs sm:text-sm font-bold text-white whitespace-nowrap shrink-0 transition-colors"
            >
              Search
            </button>
          </form>

          {suggestOpen && suggestions.length > 0 && (
            <ul
              role="listbox"
              className="absolute left-0 right-16 top-11 z-30 rounded-xl bg-[#111520] border border-white/[0.1] shadow-2xl py-1.5 overflow-hidden"
            >
              {suggestions.map((item, idx) => (
                <li key={item}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSearchSubmit(item);
                    }}
                    className={`w-full px-3.5 py-2 text-left text-sm flex items-center gap-2.5 transition-colors ${
                      idx === activeSuggestIdx
                        ? 'bg-white/[0.08] text-white'
                        : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="truncate">{item}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Category & Library Bar (visible in browse mode) */}
      {viewMode === 'browse' && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {FEED_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            const countSuffix =
              tab.id === 'subscriptions' && subscriptions.length > 0
                ? ` (${subscriptions.length})`
                : tab.id === 'history' && historyList.length > 0
                  ? ` (${historyList.length})`
                  : tab.id === 'watch-later' && watchLaterList.length > 0
                    ? ` (${watchLaterList.length})`
                    : tab.id === 'liked' && likedList.length > 0
                      ? ` (${likedList.length})`
                      : '';
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id === 'shorts') {
                    void openShortsFeed();
                  } else {
                    setActiveTab(tab.id);
                  }
                }}
                className={`h-9 px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
                  active
                    ? 'bg-red-600 text-white'
                    : 'bg-[#111520] text-slate-300 hover:text-white border border-white/[0.07]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {tab.label}
                  {countSuffix}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Search Filter Strip (visible in search mode) */}
      {viewMode === 'search' && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {SEARCH_FILTERS.map((f) => {
              const active = searchFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setSearchFilter(f.id);
                    if (submittedQuery) {
                      void executeSearch(submittedQuery, f.id);
                    }
                  }}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-white text-slate-950'
                      : 'bg-[#111520] text-slate-300 hover:text-white border border-white/[0.07]'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {submittedQuery && (
            <p className="text-xs text-slate-400">
              Results for <span className="text-white font-semibold">{submittedQuery}</span>
            </p>
          )}
        </div>
      )}

      {/* VIEW 0: REAL VERTICAL YOUTUBE SHORTS PLAYER */}
      {viewMode === 'shorts' && (
        <div
          className="relative overscroll-contain"
          {...shortsReel.swipeHandlers}
        >
          {shortsLoading ? (
            <div className="h-[calc(100vh-190px)] min-h-[500px] max-h-[780px] flex items-center justify-center">
              <div className="h-full max-h-[720px] aspect-[9/16] rounded-2xl bg-[#111520] border border-white/[0.08] animate-pulse flex items-center justify-center">
                <Loader2 className="w-8 h-8 text-red-500 animate-spin" />
              </div>
            </div>
          ) : shortsError || !activeShort ? (
            <div className="py-16 px-6 text-center rounded-2xl bg-[#111520] border border-white/[0.07] space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
              <p className="text-sm font-semibold text-white">
                {shortsError || 'No YouTube Shorts available right now.'}
              </p>
              <button
                type="button"
                onClick={() => openShortsFeed()}
                className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-bold text-white"
              >
                Retry Shorts
              </button>
            </div>
          ) : (
            (() => {
              const details = shortsDetailsMap[activeShort.videoId];
              const channelId = details?.channel.channelId || activeShort.channelId;
              const channelName = details?.channel.name || activeShort.channelName || 'YouTube Shorts';
              const channelAvatar = details?.channel.avatar || activeShort.channelAvatar;
              const channelVerified = Boolean(details?.channel.verified || activeShort.verified);
              const isSubbed = channelId ? subscribedSet.has(channelId) : false;
              const isLiked = likedSet.has(activeShort.videoId);
              const isSaved = watchLaterSet.has(activeShort.videoId);
              const shortEmbedUrl = buildYouTubeEmbedUrl(activeShort.videoId, {
                noCookie,
                loop: true,
                mute: true,
                enableJsApi: true,
                origin: typeof window !== 'undefined' ? window.location.origin : undefined,
              });

              const handleToggleShortsSound = () => {
                const nextMuted = !shortsMuted;
                setShortsMuted(nextMuted);
                sendShortCommand(nextMuted ? 'mute' : 'unMute');
                if (!nextMuted) {
                  sendShortCommand('playVideo');
                }
              };

              return (
                <div className="flex flex-col lg:flex-row items-center justify-center gap-5">
                  {/* Single Unobstructed Active Short + External Info Strip */}
                  <div className="flex flex-col items-center gap-3 w-full max-w-[490px]">
                    <div className="flex items-end sm:items-center justify-center gap-3 w-full">
                      {/* Pure 9:16 Video Frame with Smooth Vertical Slide Transition (zero resting overlays) */}
                      <div
                        ref={shortsReel.frameRef}
                        className="relative h-[min(calc(100vh-250px),720px)] min-h-[440px] aspect-[9/16] max-w-[calc(100%-64px)] rounded-2xl overflow-hidden bg-black border border-white/[0.1] shadow-2xl"
                      >
                        <div style={shortsReel.activeStyle} className="absolute inset-0 bg-black">
                          <iframe
                            ref={shortIframeRef}
                            key={`short-${activeShort.videoId}-${noCookie ? 'nc' : 'yt'}`}
                            src={shortEmbedUrl}
                            title={details?.title || activeShort.title}
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                            allowFullScreen
                            referrerPolicy="strict-origin-when-cross-origin"
                            className="w-full h-full border-0 block"
                          />
                        </div>

                        {/* Incoming Short Preview — ONLY mounted during active drag or slide animation */}
                        {shortsReel.isSwiping &&
                          shortsReel.pendingIndex !== null &&
                          shortsQueue[shortsReel.pendingIndex] && (() => {
                            const nextShort = shortsQueue[shortsReel.pendingIndex];
                            return (
                              <div
                                style={shortsReel.incomingStyle}
                                aria-hidden="true"
                                className="pointer-events-none absolute inset-0 bg-black overflow-hidden"
                              >
                                <SafeImage
                                  src={nextShort.thumbnail || fallbackThumbForVideo(nextShort.videoId)}
                                  fallbackSrc={fallbackThumbForVideo(nextShort.videoId)}
                                  alt={nextShort.title}
                                  className="w-full h-full object-cover bg-black"
                                />
                                <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-4 flex flex-col justify-end gap-0.5">
                                  <span className="text-xs font-bold text-white truncate">
                                    {nextShort.channelName || 'YouTube Shorts'}
                                  </span>
                                  <span className="text-xs text-slate-200 line-clamp-2 leading-snug">
                                    {nextShort.title}
                                  </span>
                                </div>
                              </div>
                            );
                          })()}
                      </div>

                      {/* Right-Side Shorts Action Rail (also acts as touch-drag strip on mobile) */}
                      <div className="flex flex-col items-center gap-2.5 pb-1 shrink-0 touch-none">
                        <button
                          type="button"
                          onClick={() => toggleLiked(activeShort)}
                          aria-label="Like Short"
                          className="flex flex-col items-center gap-1"
                        >
                          <span
                            className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors ${
                              isLiked
                                ? 'bg-red-600 text-white'
                                : 'bg-[#171c28] hover:bg-[#232b3d] text-white border border-white/[0.08]'
                            }`}
                          >
                            <ThumbsUp className="w-5 h-5" />
                          </span>
                          <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
                            {details?.likes || 'Like'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            const nextOpen = !shortsCommentsOpen;
                            setShortsCommentsOpen(nextOpen);
                            if (nextOpen && details?.commentsToken) {
                              setComments([]);
                              setCommentsContinuation(null);
                              void loadComments(details.commentsToken, false);
                            }
                          }}
                          aria-label="Shorts Comments"
                          className="flex flex-col items-center gap-1"
                        >
                          <span
                            className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors ${
                              shortsCommentsOpen
                                ? 'bg-white text-slate-950'
                                : 'bg-[#171c28] hover:bg-[#232b3d] text-white border border-white/[0.08]'
                            }`}
                          >
                            <MessageSquare className="w-5 h-5" />
                          </span>
                          <span className="text-[11px] font-semibold text-slate-300">Comments</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => toggleWatchLater(activeShort)}
                          aria-label="Save Short"
                          className="flex flex-col items-center gap-1"
                        >
                          <span
                            className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors ${
                              isSaved
                                ? 'bg-white text-slate-950'
                                : 'bg-[#171c28] hover:bg-[#232b3d] text-white border border-white/[0.08]'
                            }`}
                          >
                            {isSaved ? <Check className="w-5 h-5" /> : <Bookmark className="w-5 h-5" />}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-300">
                            {isSaved ? 'Saved' : 'Save'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={handleToggleShortsSound}
                          aria-label={shortsMuted ? 'Unmute Short' : 'Mute Short'}
                          className="flex flex-col items-center gap-1"
                        >
                          <span
                            className={`w-11 h-11 rounded-full flex items-center justify-center transition-colors ${
                              shortsMuted
                                ? 'bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/40'
                                : 'bg-[#171c28] hover:bg-[#232b3d] text-white border border-white/[0.08]'
                            }`}
                          >
                            {shortsMuted ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-300">
                            {shortsMuted ? 'Unmute' : 'Sound'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCopyWatchUrl(activeShort.videoId)}
                          aria-label="Copy Short Link"
                          className="flex flex-col items-center gap-1"
                        >
                          <span className="w-11 h-11 rounded-full bg-[#171c28] hover:bg-[#232b3d] text-white border border-white/[0.08] flex items-center justify-center transition-colors">
                            {copiedLink ? (
                              <Check className="w-5 h-5 text-emerald-400" />
                            ) : (
                              <Share2 className="w-5 h-5" />
                            )}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-300">
                            {copiedLink ? 'Copied' : 'Share'}
                          </span>
                        </button>

                        <a
                          href={`https://www.youtube.com/shorts/${encodeURIComponent(activeShort.videoId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Open Short on YouTube"
                          className="w-10 h-10 rounded-full bg-[#171c28] hover:bg-[#232b3d] text-slate-300 hover:text-white border border-white/[0.08] flex items-center justify-center transition-colors"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>

                        {/* Compact Mobile Prev/Next Controls */}
                        <div className="flex sm:hidden flex-col items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            disabled={activeShortIndex <= 0}
                            onClick={() => jumpToShortIndex(activeShortIndex - 1)}
                            aria-label="Previous Short"
                            className="w-10 h-10 rounded-full bg-[#171c28] hover:bg-[#232b3d] disabled:opacity-35 border border-white/[0.1] text-white flex items-center justify-center"
                          >
                            <ChevronUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={activeShortIndex >= shortsQueue.length - 1 && !shortsContinuation}
                            onClick={() => jumpToShortIndex(activeShortIndex + 1)}
                            aria-label="Next Short"
                            className="w-10 h-10 rounded-full bg-[#171c28] hover:bg-[#232b3d] disabled:opacity-35 border border-white/[0.1] text-white flex items-center justify-center"
                          >
                            <ChevronDown className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Creator & Title Bar cleanly BELOW the video frame (also swipeable on mobile) */}
                    <div className="w-full max-w-[430px] rounded-xl bg-[#111520] border border-white/[0.08] px-3.5 py-2.5 space-y-1.5 touch-none">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (channelId) void openChannel(channelId);
                          }}
                          className="flex items-center gap-2 min-w-0 text-left group"
                        >
                          <div className="w-8 h-8 rounded-full overflow-hidden bg-[#181e2c] border border-white/20 shrink-0">
                            <SafeImage
                              src={channelAvatar}
                              alt={channelName}
                              fallbackLabel={channelName}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <span className="text-xs font-bold text-white truncate group-hover:underline inline-flex items-center gap-1">
                            <span className="truncate">{channelName}</span>
                            {channelVerified && <CheckCircle2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                          </span>
                        </button>

                        {channelId && (
                          <button
                            type="button"
                            onClick={() =>
                              toggleSubscribe({
                                channelId,
                                name: channelName,
                                avatar: channelAvatar,
                              })
                            }
                            className={`h-7 px-3 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors ${
                              isSubbed
                                ? 'bg-white/15 text-white hover:bg-white/25'
                                : 'bg-white text-slate-950 hover:bg-slate-200'
                            }`}
                          >
                            {isSubbed ? 'Subscribed' : 'Subscribe'}
                          </button>
                        )}
                      </div>

                      <p className="text-xs font-medium text-slate-200 line-clamp-2">
                        {details?.title || activeShort.title}
                      </p>
                    </div>
                  </div>

                  {/* Live Shorts Comments Side Panel */}
                  {shortsCommentsOpen && (
                    <aside className="w-full max-w-[440px] lg:w-[380px] h-[460px] lg:h-[calc(100vh-190px)] lg:max-h-[780px] rounded-2xl bg-[#111520] border border-white/[0.08] flex flex-col overflow-hidden">
                      <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between">
                        <span className="text-sm font-bold text-white">
                          Comments {comments.length > 0 ? `(${comments.length}${commentsContinuation ? '+' : ''})` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => setShortsCommentsOpen(false)}
                          aria-label="Close comments"
                          className="text-slate-400 hover:text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex-1 overflow-y-auto p-4 space-y-4">
                        {commentsLoading ? (
                          <div className="space-y-3">
                            {Array.from({ length: 5 }).map((_, i) => (
                              <div key={i} className="h-12 rounded-xl bg-white/[0.04] animate-pulse" />
                            ))}
                          </div>
                        ) : comments.length === 0 ? (
                          <p className="text-xs text-slate-400">
                            No comments available for this Short.
                          </p>
                        ) : (
                          <>
                            {comments.map((c) => (
                              <div key={c.commentId} className="flex items-start gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (c.authorChannelId) void openChannel(c.authorChannelId);
                                  }}
                                  className="w-8 h-8 rounded-full overflow-hidden bg-[#181e2c] border border-white/[0.08] shrink-0"
                                >
                                  <SafeImage
                                    src={c.authorAvatar}
                                    alt={c.author}
                                    fallbackLabel={c.author}
                                    className="w-full h-full object-cover"
                                  />
                                </button>
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div className="flex items-center gap-2 text-xs">
                                    <span className={`font-semibold truncate ${c.isCreator ? 'text-red-400' : 'text-slate-200'}`}>
                                      {c.author}
                                    </span>
                                    {c.published && (
                                      <span className="text-slate-500 tabular-nums shrink-0">{c.published}</span>
                                    )}
                                  </div>
                                  <p className="text-xs text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
                                    {c.text}
                                  </p>
                                  {c.likes && (
                                    <p className="text-[11px] text-slate-500 tabular-nums inline-flex items-center gap-1">
                                      <ThumbsUp className="w-3 h-3" />
                                      {c.likes}
                                    </p>
                                  )}
                                </div>
                              </div>
                            ))}

                            {commentsContinuation && (
                              <button
                                type="button"
                                disabled={commentsLoadingMore}
                                onClick={() => loadComments(commentsContinuation, true)}
                                className="w-full h-9 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs font-semibold text-white inline-flex items-center justify-center gap-2"
                              >
                                {commentsLoadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                <span>Load More Comments</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </aside>
                  )}

                  {/* Desktop Floating Up / Down Controls */}
                  <div className="hidden sm:flex flex-col items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      disabled={activeShortIndex <= 0}
                      onClick={() => jumpToShortIndex(activeShortIndex - 1)}
                      aria-label="Previous Short"
                      className="w-11 h-11 rounded-full bg-[#171c28] hover:bg-[#232b3d] disabled:opacity-35 border border-white/[0.1] text-white flex items-center justify-center transition-colors"
                    >
                      <ChevronUp className="w-5 h-5" />
                    </button>
                    <span className="text-xs font-mono tabular-nums text-slate-400">
                      {activeShortIndex + 1}/{shortsQueue.length}
                    </span>
                    <button
                      type="button"
                      disabled={activeShortIndex >= shortsQueue.length - 1 && !shortsContinuation}
                      onClick={() => jumpToShortIndex(activeShortIndex + 1)}
                      aria-label="Next Short"
                      className="w-11 h-11 rounded-full bg-[#171c28] hover:bg-[#232b3d] disabled:opacity-35 border border-white/[0.1] text-white flex items-center justify-center transition-colors"
                    >
                      <ChevronDown className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              );
            })()
          )}
        </div>
      )}

      {/* VIEW 1: WATCH VIDEO */}
      {viewMode === 'watch' && watchingItem && (
        <div className={theaterMode ? 'space-y-6' : 'grid grid-cols-1 lg:grid-cols-[1fr_370px] gap-6 items-start'}>
          <div className="space-y-4 min-w-0">
            {/* Player Frame */}
            <div className="rounded-2xl overflow-hidden bg-black border border-white/[0.08]">
              <div
                className={
                  watchingItem.isShort
                    ? 'aspect-[9/16] max-w-[400px] mx-auto bg-black'
                    : 'aspect-video w-full bg-black'
                }
              >
                <iframe
                  key={`${watchingItem.videoId}-${noCookie ? 'nc' : 'yt'}-${loopVideo ? 'loop' : 'once'}-${startSeconds}-${playerNonce}`}
                  src={activeEmbedUrl}
                  title={watchDetails?.title || watchingItem.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="w-full h-full border-0"
                />
              </div>
            </div>

            {/* Player Control Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setNoCookie((v) => !v)}
                  className="h-8 px-3 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.08] text-slate-200 font-semibold whitespace-nowrap shrink-0 transition-colors"
                >
                  {noCookie ? 'Embed: No-Cookie' : 'Embed: Standard'}
                </button>

                <button
                  type="button"
                  onClick={() => setLoopVideo((v) => !v)}
                  className={`h-8 px-3 rounded-lg border font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    loopVideo
                      ? 'bg-red-600/20 border-red-500/40 text-red-300'
                      : 'bg-[#111520] hover:bg-[#192030] border-white/[0.08] text-slate-300'
                  }`}
                >
                  <Repeat className="w-3.5 h-3.5" />
                  <span>Loop</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTheaterMode((v) => !v)}
                  className="hidden lg:inline-flex h-8 px-3 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.08] text-slate-300 font-semibold items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  {theaterMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  <span>{theaterMode ? 'Default View' : 'Theater'}</span>
                </button>

                {watchDetails && watchDetails.related.length > 0 && (
                  <button
                    type="button"
                    onClick={() => openVideo(watchDetails.related[0])}
                    className="h-8 px-3 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.08] text-slate-200 font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    <span>Next Video</span>
                  </button>
                )}
              </div>

              <a
                href={`https://www.youtube.com/watch?v=${encodeURIComponent(watchingItem.videoId)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="h-8 px-3 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.08] text-slate-300 hover:text-white font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open on YouTube</span>
              </a>
            </div>

            {/* Video Title */}
            <h1 className="text-lg sm:text-xl font-bold text-white leading-snug">
              {watchDetails?.title || watchingItem.title}
            </h1>

            {/* Channel & Actions Row */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-white/[0.07]">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    const cid = watchDetails?.channel.channelId || watchingItem.channelId;
                    if (cid) void openChannel(cid);
                  }}
                  className="w-10 h-10 rounded-full overflow-hidden bg-[#181e2c] border border-white/[0.08] shrink-0"
                >
                  <SafeImage
                    src={watchDetails?.channel.avatar || watchingItem.channelAvatar}
                    alt={watchDetails?.channel.name || watchingItem.channelName}
                    fallbackLabel={watchDetails?.channel.name || watchingItem.channelName}
                    className="w-full h-full object-cover"
                  />
                </button>

                <div className="min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      const cid = watchDetails?.channel.channelId || watchingItem.channelId;
                      if (cid) void openChannel(cid);
                    }}
                    className="flex items-center gap-1.5 text-sm font-bold text-white hover:text-red-400 transition-colors max-w-full"
                  >
                    <span className="truncate">{watchDetails?.channel.name || watchingItem.channelName}</span>
                    {(watchDetails?.channel.verified || watchingItem.verified) && (
                      <CheckCircle2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    )}
                  </button>
                  {watchDetails?.channel.subscribers && (
                    <p className="text-xs text-slate-400 tabular-nums">
                      {watchDetails.channel.subscribers}
                    </p>
                  )}
                </div>

                {(watchDetails?.channel.channelId || watchingItem.channelId) && (
                  <button
                    type="button"
                    onClick={() =>
                      toggleSubscribe({
                        channelId: watchDetails?.channel.channelId || watchingItem.channelId,
                        name: watchDetails?.channel.name || watchingItem.channelName,
                        avatar: watchDetails?.channel.avatar || watchingItem.channelAvatar,
                      })
                    }
                    className={`ml-2 h-9 px-4 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                      subscribedSet.has(watchDetails?.channel.channelId || watchingItem.channelId)
                        ? 'bg-white/[0.1] hover:bg-white/[0.15] text-white'
                        : 'bg-white hover:bg-slate-200 text-slate-950'
                    }`}
                  >
                    {subscribedSet.has(watchDetails?.channel.channelId || watchingItem.channelId)
                      ? 'Subscribed'
                      : 'Subscribe'}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => toggleLiked(watchingItem)}
                  className={`h-9 px-3.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    likedSet.has(watchingItem.videoId)
                      ? 'bg-red-600 border-red-500 text-white'
                      : 'bg-[#111520] hover:bg-[#192030] border-white/[0.08] text-slate-200'
                  }`}
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                  <span className="tabular-nums">{watchDetails?.likes || 'Like'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => toggleWatchLater(watchingItem)}
                  className={`h-9 px-3.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                    watchLaterSet.has(watchingItem.videoId)
                      ? 'bg-white text-slate-950 border-white'
                      : 'bg-[#111520] hover:bg-[#192030] border-white/[0.08] text-slate-200'
                  }`}
                >
                  {watchLaterSet.has(watchingItem.videoId) ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Bookmark className="w-3.5 h-3.5" />
                  )}
                  <span>{watchLaterSet.has(watchingItem.videoId) ? 'Saved' : 'Save'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleCopyWatchUrl(watchingItem.videoId)}
                  className="h-9 px-3.5 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.08] text-xs font-semibold text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
                </button>
              </div>
            </div>

            {/* Description Panel */}
            <div className="rounded-xl bg-[#111520] border border-white/[0.07] p-4 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-200 tabular-nums">
                {watchLoading ? (
                  <span className="text-slate-400">Loading video info...</span>
                ) : (
                  <>
                    {watchDetails?.views && <span>{watchDetails.views}</span>}
                    {watchDetails?.views && watchDetails?.publishDate && <span aria-hidden="true">·</span>}
                    {watchDetails?.publishDate && <span>{watchDetails.publishDate}</span>}
                  </>
                )}
              </div>

              {watchError && (
                <p className="text-xs text-rose-300 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{watchError}</span>
                </p>
              )}

              {watchDetails?.description && (
                <>
                  <div className={`text-sm text-slate-300 leading-relaxed break-words ${descExpanded ? '' : 'line-clamp-3'}`}>
                    {renderDescriptionWithTimestamps(watchDetails.description)}
                  </div>
                  {watchDetails.description.length > 140 && (
                    <button
                      type="button"
                      onClick={() => setDescExpanded((v) => !v)}
                      className="text-xs font-bold text-white hover:text-red-400 inline-flex items-center gap-1 pt-1"
                    >
                      {descExpanded ? (
                        <>
                          <span>Show less</span>
                          <ChevronUp className="w-3.5 h-3.5" />
                        </>
                      ) : (
                        <>
                          <span>Show more</span>
                          <ChevronDown className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                  )}
                </>
              )}
            </div>

            {/* Live Comments */}
            <div className="space-y-4 pt-2">
              <div className="flex items-center gap-2 text-base font-bold text-white">
                <MessageSquare className="w-4 h-4 text-slate-400" />
                <span>Comments</span>
                {comments.length > 0 && (
                  <span className="text-xs font-mono tabular-nums text-slate-400">
                    ({comments.length}{commentsContinuation ? '+' : ''})
                  </span>
                )}
              </div>

              {commentsLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="h-14 rounded-xl bg-[#111520] animate-pulse" />
                  ))}
                </div>
              ) : comments.length === 0 ? (
                <p className="text-xs text-slate-500">
                  {watchLoading ? 'Fetching comments...' : 'Comments are unavailable or turned off for this video.'}
                </p>
              ) : (
                <div className="space-y-4">
                  {comments.map((c) => (
                    <div key={c.commentId} className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (c.authorChannelId) void openChannel(c.authorChannelId);
                        }}
                        className="w-9 h-9 rounded-full overflow-hidden bg-[#181e2c] border border-white/[0.08] shrink-0"
                      >
                        <SafeImage
                          src={c.authorAvatar}
                          alt={c.author}
                          fallbackLabel={c.author}
                          className="w-full h-full object-cover"
                        />
                      </button>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              if (c.authorChannelId) void openChannel(c.authorChannelId);
                            }}
                            className={`font-semibold hover:underline ${
                              c.isCreator ? 'text-red-400' : 'text-slate-200'
                            }`}
                          >
                            {c.author}
                          </button>
                          {c.isCreator && (
                            <span className="text-[11px] font-semibold text-red-400">Creator</span>
                          )}
                          {c.published && (
                            <span className="text-slate-500 tabular-nums">{c.published}</span>
                          )}
                        </div>

                        <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap break-words">
                          {c.text}
                        </p>

                        <div className="flex items-center gap-3 text-xs text-slate-500 tabular-nums">
                          {c.likes && (
                            <span className="inline-flex items-center gap-1">
                              <ThumbsUp className="w-3 h-3" />
                              {c.likes}
                            </span>
                          )}
                          {c.replyCount > 0 && (
                            <span>
                              {c.replyCount} {c.replyCount === 1 ? 'reply' : 'replies'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}

                  {commentsContinuation && (
                    <button
                      type="button"
                      disabled={commentsLoadingMore}
                      onClick={() => loadComments(commentsContinuation, true)}
                      className="h-9 px-4 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.08] text-xs font-semibold text-white inline-flex items-center gap-2 disabled:opacity-60"
                    >
                      {commentsLoadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Load More Comments</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Rail: Up Next / Related Videos */}
          <aside className="space-y-3">
            <h2 className="text-sm font-bold text-slate-200">Up Next</h2>

            {watchLoading && (!watchDetails || watchDetails.related.length === 0) ? (
              <div className="space-y-2.5">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="h-24 rounded-xl bg-[#111520] animate-pulse" />
                ))}
              </div>
            ) : !watchDetails || watchDetails.related.length === 0 ? (
              <p className="text-xs text-slate-500">No related videos returned.</p>
            ) : (
              <div className="space-y-2.5">
                {watchDetails.related.map((rel) => {
                  const meta = [rel.views, rel.published].filter(Boolean).join(' · ');
                  return (
                    <div key={rel.videoId} className="group flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => openVideo(rel)}
                        className="relative w-40 aspect-video rounded-lg overflow-hidden bg-[#111520] border border-white/[0.06] shrink-0"
                      >
                        <SafeImage
                          src={rel.thumbnail || fallbackThumbForVideo(rel.videoId)}
                          fallbackSrc={fallbackThumbForVideo(rel.videoId)}
                          alt={rel.title}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform"
                        />
                        {rel.duration && (
                          <span
                            className={`absolute bottom-1 right-1 px-1 py-0.5 rounded text-[10px] font-semibold font-mono tabular-nums ${
                              rel.isLive ? 'bg-red-600 text-white' : 'bg-black/85 text-white'
                            }`}
                          >
                            {rel.duration}
                          </span>
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => openVideo(rel)}
                          className="text-left block w-full"
                        >
                          <h3 className="text-xs font-semibold text-white leading-snug line-clamp-2 group-hover:text-red-400 transition-colors">
                            {rel.title}
                          </h3>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (rel.channelId) void openChannel(rel.channelId);
                            else void openVideo(rel);
                          }}
                          className="mt-1 text-[11px] text-slate-400 hover:text-slate-200 truncate block max-w-full"
                        >
                          {rel.channelName}
                        </button>
                        {meta && (
                          <p className="text-[11px] text-slate-500 tabular-nums truncate mt-0.5">{meta}</p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        </div>
      )}

      {/* VIEW 2: CHANNEL PAGE */}
      {viewMode === 'channel' && (
        <div className="space-y-6">
          {channelLoading ? (
            <div className="space-y-4">
              <div className="h-36 sm:h-48 rounded-2xl bg-[#111520] animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="aspect-video rounded-xl bg-[#111520] animate-pulse" />
                ))}
              </div>
            </div>
          ) : channelError || !channelData ? (
            <div className="py-12 px-6 text-center rounded-2xl bg-[#111520] border border-white/[0.07] space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
              <p className="text-sm font-semibold text-white">
                {channelError || 'Could not load this YouTube channel.'}
              </p>
              <button
                type="button"
                onClick={() => setViewMode(previousBrowseMode)}
                className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-bold text-white"
              >
                Back to Videos
              </button>
            </div>
          ) : (
            <>
              {channelData.banner && (
                <div className="w-full h-28 sm:h-44 rounded-2xl overflow-hidden bg-[#111520] border border-white/[0.07]">
                  <SafeImage
                    src={channelData.banner}
                    alt={`${channelData.name} banner`}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/[0.07]">
                <div className="flex items-start sm:items-center gap-4 min-w-0">
                  <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden bg-[#181e2c] border border-white/[0.1] shrink-0">
                    <SafeImage
                      src={channelData.avatar}
                      alt={channelData.name}
                      fallbackLabel={channelData.name}
                      className="w-full h-full object-cover"
                    />
                  </div>

                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <h1 className="text-xl sm:text-2xl font-extrabold text-white truncate">
                        {channelData.name}
                      </h1>
                      {channelData.verified && (
                        <CheckCircle2 className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                    </div>

                    <p className="text-xs text-slate-400 tabular-nums">
                      {[channelData.handle, channelData.subscribers, channelData.videoCount]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>

                    {channelData.description && (
                      <div>
                        <p
                          className={`text-xs text-slate-400 max-w-2xl ${
                            channelDescExpanded ? 'whitespace-pre-wrap' : 'line-clamp-2'
                          }`}
                        >
                          {channelData.description}
                        </p>
                        {channelData.description.length > 140 && (
                          <button
                            type="button"
                            onClick={() => setChannelDescExpanded((v) => !v)}
                            className="text-xs font-semibold text-white hover:text-red-400 mt-0.5"
                          >
                            {channelDescExpanded ? 'Show less' : 'Read more'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      toggleSubscribe({
                        channelId: channelData.channelId,
                        name: channelData.name,
                        avatar: channelData.avatar,
                        handle: channelData.handle,
                      })
                    }
                    className={`h-9 px-4 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                      subscribedSet.has(channelData.channelId)
                        ? 'bg-white/[0.1] hover:bg-white/[0.15] text-white'
                        : 'bg-white hover:bg-slate-200 text-slate-950'
                    }`}
                  >
                    {subscribedSet.has(channelData.channelId) ? 'Subscribed' : 'Subscribe'}
                  </button>

                  <a
                    href={`https://www.youtube.com/channel/${encodeURIComponent(channelData.channelId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-9 px-3 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.08] text-xs font-semibold text-slate-300 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>YouTube</span>
                  </a>
                </div>
              </div>

              {channelData.videos.length === 0 ? (
                <div className="py-12 text-center rounded-2xl bg-[#111520] border border-white/[0.07] text-sm text-slate-400">
                  No public uploads found on this channel.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
                    {channelData.videos.map((v) => renderVideoCard(v, { hideChannelRow: true }))}
                  </div>

                  {channelData.continuation && (
                    <div className="flex justify-center pt-2">
                      <button
                        type="button"
                        disabled={channelLoadingMore}
                        onClick={loadMoreChannelVideos}
                        className="h-10 px-6 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.1] text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-60"
                      >
                        {channelLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                        <span>Load More Uploads</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* VIEW 3: SEARCH RESULTS */}
      {viewMode === 'search' && (
        <div className="space-y-6">
          {searchLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <div className="aspect-video rounded-xl bg-[#111520] animate-pulse" />
                  <div className="h-4 w-4/5 rounded bg-[#111520] animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-[#111520] animate-pulse" />
                </div>
              ))}
            </div>
          ) : searchError ? (
            <div className="py-12 px-6 text-center rounded-2xl bg-[#111520] border border-white/[0.07] space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
              <p className="text-sm font-semibold text-white">{searchError}</p>
              <button
                type="button"
                onClick={() => executeSearch(submittedQuery, searchFilter)}
                className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-bold text-white"
              >
                Try Again
              </button>
            </div>
          ) : searchVideos.length === 0 && searchChannels.length === 0 ? (
            <div className="py-16 text-center rounded-2xl bg-[#111520] border border-white/[0.07]">
              <p className="text-slate-200 font-semibold">No YouTube results found for "{submittedQuery}".</p>
              <p className="text-xs text-slate-500 mt-1">Try different keywords or switch the filter tab.</p>
            </div>
          ) : (
            <>
              {searchChannels.length > 0 && (
                <div className="space-y-3">
                  <h2 className="text-sm font-bold text-slate-300">Channels</h2>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {searchChannels.map((ch) => (
                      <div
                        key={ch.channelId}
                        className="p-3.5 rounded-xl bg-[#111520] border border-white/[0.07] flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => openChannel(ch.channelId)}
                          className="flex items-center gap-3 min-w-0 text-left flex-1"
                        >
                          <div className="w-14 h-14 rounded-full overflow-hidden bg-[#181e2c] border border-white/[0.08] shrink-0">
                            <SafeImage
                              src={ch.avatar}
                              alt={ch.title}
                              fallbackLabel={ch.title}
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-bold text-white truncate">{ch.title}</span>
                              {ch.verified && <CheckCircle2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                            </div>
                            <p className="text-xs text-slate-400 tabular-nums truncate">
                              {[ch.handle, ch.subscriberCount].filter(Boolean).join(' · ')}
                            </p>
                            {ch.description && (
                              <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">{ch.description}</p>
                            )}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            toggleSubscribe({
                              channelId: ch.channelId,
                              name: ch.title,
                              avatar: ch.avatar,
                              handle: ch.handle,
                            })
                          }
                          className={`h-8 px-3.5 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                            subscribedSet.has(ch.channelId)
                              ? 'bg-white/[0.1] text-white'
                              : 'bg-white text-slate-950 hover:bg-slate-200'
                          }`}
                        >
                          {subscribedSet.has(ch.channelId) ? 'Subscribed' : 'Subscribe'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {searchVideos.length > 0 && (
                <div
                  className={
                    searchFilter === 'shorts'
                      ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4'
                      : 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5'
                  }
                >
                  {searchVideos.map((v) => renderVideoCard(v))}
                </div>
              )}

              {searchContinuation && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={searchLoadingMore}
                    onClick={() => executeSearch(submittedQuery, searchFilter, searchContinuation)}
                    className="h-10 px-6 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.1] text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-60"
                  >
                    {searchLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Load More Results</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* VIEW 4: BROWSE FEED & PERSONAL LIBRARY */}
      {viewMode === 'browse' && (
        <div className="space-y-4">
          {activeTab === 'subscriptions' && subscriptions.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {subscriptions.map((sub) => (
                <button
                  key={sub.channelId}
                  type="button"
                  onClick={() => openChannel(sub.channelId)}
                  className="h-9 pl-1.5 pr-3 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.08] flex items-center gap-2 shrink-0 transition-colors"
                >
                  <div className="w-6 h-6 rounded-full overflow-hidden bg-[#181e2c] shrink-0">
                    <SafeImage
                      src={sub.avatar}
                      alt={sub.name}
                      fallbackLabel={sub.name}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <span className="text-xs font-semibold text-slate-200 max-w-[140px] truncate">
                    {sub.name}
                  </span>
                </button>
              ))}
            </div>
          )}

          {(activeTab === 'history' || activeTab === 'watch-later' || activeTab === 'liked') &&
            activeLibraryVideos.length > 0 && (
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-400 tabular-nums">
                  {activeLibraryVideos.length}{' '}
                  {activeLibraryVideos.length === 1 ? 'video' : 'videos'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (activeTab === 'history') setHistoryList([]);
                    if (activeTab === 'watch-later') setWatchLaterList([]);
                    if (activeTab === 'liked') setLikedList([]);
                  }}
                  className="h-8 px-3 rounded-lg bg-[#111520] hover:bg-rose-950/50 border border-white/[0.08] text-xs font-semibold text-slate-300 hover:text-rose-300 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear List</span>
                </button>
              </div>
            )}

          {feedLoading ? (
            <div
              className={
                activeTab === 'shorts'
                  ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4'
                  : 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5'
              }
            >
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="space-y-2">
                  <div
                    className={`${
                      activeTab === 'shorts' ? 'aspect-[9/16]' : 'aspect-video'
                    } rounded-xl bg-[#111520] animate-pulse`}
                  />
                  <div className="h-4 w-4/5 rounded bg-[#111520] animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-[#111520] animate-pulse" />
                </div>
              ))}
            </div>
          ) : feedError ? (
            <div className="py-12 px-6 text-center rounded-2xl bg-[#111520] border border-white/[0.07] space-y-3">
              <AlertCircle className="w-8 h-8 text-rose-400 mx-auto" />
              <p className="text-sm font-semibold text-white">{feedError}</p>
              <button
                type="button"
                onClick={() => loadBrowseFeed(activeTab)}
                className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-bold text-white"
              >
                Retry
              </button>
            </div>
          ) : activeLibraryVideos.length === 0 ? (
            <div className="py-16 px-6 text-center rounded-2xl bg-[#111520] border border-white/[0.07] space-y-2">
              <Tv className="w-8 h-8 text-slate-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-200">
                {activeTab === 'subscriptions'
                  ? 'No subscribed channels yet.'
                  : activeTab === 'history'
                    ? 'Your watch history is empty.'
                    : activeTab === 'watch-later'
                      ? 'No videos saved to Watch Later.'
                      : activeTab === 'liked'
                        ? 'No liked videos yet.'
                        : 'No videos available in this feed right now.'}
              </p>
              <p className="text-xs text-slate-500">
                {activeTab === 'subscriptions'
                  ? 'Subscribe to any channel while watching or searching to see their newest uploads here.'
                  : 'Browse Home or search for any creator, game, or music video.'}
              </p>
            </div>
          ) : (
            <>
              <div
                className={
                  activeTab === 'shorts'
                    ? 'grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-4'
                    : 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5'
                }
              >
                {activeLibraryVideos.map((v) => renderVideoCard(v))}
              </div>

              {activeTab !== 'history' &&
                activeTab !== 'watch-later' &&
                activeTab !== 'liked' &&
                activeTab !== 'subscriptions' &&
                feedContinuation && (
                  <div className="flex justify-center pt-2">
                    <button
                      type="button"
                      disabled={feedLoadingMore}
                      onClick={() => loadBrowseFeed(activeTab, feedContinuation)}
                      className="h-10 px-6 rounded-lg bg-[#111520] hover:bg-[#192030] border border-white/[0.1] text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-60"
                    >
                      {feedLoadingMore && <Loader2 className="w-4 h-4 animate-spin" />}
                      <span>Load More Videos</span>
                    </button>
                  </div>
                )}
            </>
          )}
        </div>
      )}
    </section>
  );
};
