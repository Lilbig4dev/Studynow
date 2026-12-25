import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Search,
  Home,
  Library,
  Heart,
  Plus,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Volume2,
  VolumeX,
  ListMusic,
  Mic2,
  Upload,
  Trash2,
  X,
  Music2,
  ChevronRight,
  ChevronLeft,
  Loader2,
  AlertCircle,
  Check,
  ExternalLink,
} from 'lucide-react';

interface BlueifyTrack {
  id: string;
  source: 'stream' | 'local';
  title: string;
  artist: string;
  album?: string;
  duration: string;
  durationSec: number;
  thumb: string;
  audioUrl?: string;
}

interface BlueifySectionData {
  section: string;
  tracks: BlueifyTrack[];
}

interface BlueifyPlaylist {
  id: string;
  name: string;
  tracks: BlueifyTrack[];
}

interface LyricLine {
  time: number;
  text: string;
}

type BlueifyView = 'browse' | 'search' | 'library' | 'local' | 'playlist' | 'player';

const LIKES_KEY = 'studymath_blueify_likes_v2';
const PLAYLISTS_KEY = 'studymath_blueify_playlists_v2';

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function parseLrc(lrc: string): LyricLine[] {
  const lines: LyricLine[] = [];
  for (const rawLine of lrc.split(/\r?\n/)) {
    const matches = [...rawLine.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
    if (!matches.length) continue;
    const text = rawLine.replace(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g, '').trim();
    if (!text) continue;
    for (const m of matches) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const frac = m[3] ? Number(m[3].padEnd(3, '0')) / 1000 : 0;
      lines.push({ time: min * 60 + sec + frac, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

export const BlueifySection: React.FC = () => {
  const [view, setView] = useState<BlueifyView>('browse');
  const [sections, setSections] = useState<BlueifySectionData[]>([]);
  const [homeLoading, setHomeLoading] = useState(true);
  const [homeError, setHomeError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<BlueifyTrack[]>([]);
  const [searching, setSearching] = useState(false);

  const [likedTracks, setLikedTracks] = useState<BlueifyTrack[]>(() =>
    loadJson<BlueifyTrack[]>(LIKES_KEY, [])
  );
  const [playlists, setPlaylists] = useState<BlueifyPlaylist[]>(() =>
    loadJson<BlueifyPlaylist[]>(PLAYLISTS_KEY, [])
  );
  const [localTracks, setLocalTracks] = useState<BlueifyTrack[]>([]);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<BlueifyTrack | null>(null);

  // Playback state
  const [currentTrack, setCurrentTrack] = useState<BlueifyTrack | null>(null);
  const [queue, setQueue] = useState<BlueifyTrack[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showQueue, setShowQueue] = useState(false);

  // Lyrics state
  const [syncedLyrics, setSyncedLyrics] = useState<LyricLine[]>([]);
  const [plainLyrics, setPlainLyrics] = useState<string | null>(null);
  const [lyricsDuration, setLyricsDuration] = useState<number | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [lyricOffsets, setLyricOffsets] = useState<Record<string, number>>(() =>
    loadJson<Record<string, number>>('studymath_blueify_lyric_offsets_v1', {})
  );
  const [smoothTime, setSmoothTime] = useState(0);
  const syncAnchorRef = useRef<{ time: number; perf: number }>({ time: 0, perf: performance.now() });

  const [playerMode, setPlayerMode] = useState<'blueify' | 'bikesense_raw'>('blueify');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lyricLineRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const prevViewRef = useRef<BlueifyView>('browse');
  const playSeqRef = useRef(0);
  const switchingRef = useRef(false);
  const isPlayingRef = useRef(false);
  const mutedRef = useRef(false);
  const volumeRef = useRef(0.8);
  const repeatRef = useRef(false);
  const queueRef = useRef<BlueifyTrack[]>([]);
  const currentTrackRef = useRef<BlueifyTrack | null>(null);
  const handleNextRef = useRef<() => void>(() => {});

  isPlayingRef.current = isPlaying;
  mutedRef.current = muted;
  volumeRef.current = volume;
  repeatRef.current = repeat;
  queueRef.current = queue;
  currentTrackRef.current = currentTrack;

  const likedIds = useMemo(() => new Set(likedTracks.map((t) => t.id)), [likedTracks]);

  // Persist user library
  useEffect(() => {
    try {
      localStorage.setItem(LIKES_KEY, JSON.stringify(likedTracks));
    } catch {
      // ignore quota
    }
  }, [likedTracks]);

  useEffect(() => {
    try {
      localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(playlists));
    } catch {
      // ignore quota
    }
  }, [playlists]);

  // Fetch Blueify home sections from our server
  const fetchHome = useCallback(async () => {
    setHomeLoading(true);
    setHomeError(null);
    try {
      const res = await fetch('/api/blueify/home', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { sections?: BlueifySectionData[] };
      setSections(Array.isArray(data.sections) ? data.sections : []);
    } catch {
      setHomeError('Music is unavailable right now. Please try again.');
    } finally {
      setHomeLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchHome();
  }, [fetchHome]);

  // Debounced song search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/blueify/search?q=${encodeURIComponent(q)}`);
        if (!res.ok) throw new Error('Search failed');
        const data = (await res.json()) as { tracks?: BlueifyTrack[] };
        if (!cancelled) {
          setSearchResults(Array.isArray(data.tracks) ? data.tracks : []);
        }
      } catch {
        if (!cancelled) setSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery]);

  // Persist custom per-track lyric offsets
  useEffect(() => {
    try {
      localStorage.setItem('studymath_blueify_lyric_offsets_v1', JSON.stringify(lyricOffsets));
    } catch {
      // ignore quota
    }
  }, [lyricOffsets]);

  // Keep smooth interpolation anchor synced with real playback time updates
  useEffect(() => {
    syncAnchorRef.current = { time: currentTime, perf: performance.now() };
    setSmoothTime(currentTime);
  }, [currentTime]);

  // Smooth 60fps time progression for Spotify-style beat-accurate lyric highlights
  useEffect(() => {
    if (!isPlaying || view !== 'player' || syncedLyrics.length === 0) return;
    let rafId = 0;
    const tick = () => {
      const elapsed = (performance.now() - syncAnchorRef.current.perf) / 1000;
      setSmoothTime(syncAnchorRef.current.time + Math.max(0, Math.min(elapsed, 2)));
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, view, syncedLyrics.length]);

  // Fetch duration-matched synced lyrics whenever current track changes
  useEffect(() => {
    if (!currentTrack) {
      setSyncedLyrics([]);
      setPlainLyrics(null);
      setLyricsDuration(null);
      return;
    }
    let cancelled = false;
    setLyricsLoading(true);
    setSyncedLyrics([]);
    setPlainLyrics(null);
    setLyricsDuration(null);
    const durParam = currentTrack.durationSec > 0 ? `&duration=${Math.round(currentTrack.durationSec)}` : '';
    const pathKey = encodeURIComponent(
      (currentTrack.id || `${currentTrack.artist}-${currentTrack.title}`).slice(0, 80)
    );
    fetch(
      `/api/blueify/lyrics/${pathKey}?artist=${encodeURIComponent(currentTrack.artist)}&title=${encodeURIComponent(
        currentTrack.title
      )}${durParam}`,
      { cache: 'no-store' }
    )
      .then((r) => (r.ok ? r.json() : null))
      .then(
        (
          data: {
            syncedLyrics?: string | null;
            plainLyrics?: string | null;
            duration?: number | null;
          } | null
        ) => {
          if (cancelled || !data) return;
          if (data.syncedLyrics) {
            setSyncedLyrics(parseLrc(data.syncedLyrics));
          }
          setPlainLyrics(data.plainLyrics || null);
          setLyricsDuration(typeof data.duration === 'number' ? data.duration : null);
        }
      )
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLyricsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentTrack]);

  const prepareNextTrack = useCallback((track: BlueifyTrack, list: BlueifyTrack[]) => {
    const idx = list.findIndex((t) => t.id === track.id);
    const next = list[idx + 1] || (repeatRef.current ? list[0] : null);
    if (next && next.source === 'stream') {
      fetch(`/api/sp/audio/${encodeURIComponent(next.id)}?prepare=1`).catch(() => {});
    }
  }, []);

  // Play track helper — manages audio.src imperatively inside the click gesture (matches bikesense)
  const playTrack = useCallback(
    (track: BlueifyTrack, list?: BlueifyTrack[]) => {
      const nextList =
        list && list.length > 0
          ? list
          : queueRef.current.some((t) => t.id === track.id)
          ? queueRef.current
          : [track, ...queueRef.current];
      setQueue(nextList);
      setCurrentTrack(track);
      setCurrentTime(0);
      setDuration(track.durationSec || 0);
      setIsPlaying(true);

      const seq = ++playSeqRef.current;
      setStatusMsg(null);
      const loadingTimer = window.setTimeout(() => {
        if (playSeqRef.current === seq) {
          setStatusMsg('Loading audio...');
        }
      }, 900);

      const audio = audioRef.current;
      if (!audio) {
        window.clearTimeout(loadingTimer);
        return;
      }

      const streamSrc =
        track.source === 'local' && track.audioUrl
          ? track.audioUrl
          : `/api/sp/audio/${encodeURIComponent(track.id)}`;

      switchingRef.current = true;
      try {
        audio.pause();
        audio.src = streamSrc;
        audio.currentTime = 0;
        audio.volume = mutedRef.current ? 0 : volumeRef.current;
        audio.muted = mutedRef.current;
        audio
          .play()
          .then(() => {
            window.clearTimeout(loadingTimer);
            if (playSeqRef.current !== seq) return;
            switchingRef.current = false;
            setIsPlaying(true);
            setStatusMsg(null);
            prepareNextTrack(track, nextList);
          })
          .catch((err: unknown) => {
            window.clearTimeout(loadingTimer);
            switchingRef.current = false;
            if (playSeqRef.current !== seq) return;
            const errName = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
            if (errName === 'AbortError') return;
            if (errName === 'NotAllowedError') {
              setIsPlaying(false);
              setStatusMsg('Tap play to start audio');
              return;
            }
            setIsPlaying(false);
            setStatusMsg("Couldn't play this track — try another or skip.");
          });
      } catch {
        window.clearTimeout(loadingTimer);
        switchingRef.current = false;
      }
    },
    [prepareNextTrack]
  );

  // Synchronous user-gesture play/pause toggle (required for iOS Safari)
  const togglePlayPause = useCallback(() => {
    const audio = audioRef.current;
    const track = currentTrackRef.current;
    if (!audio || !track) return;
    if (audio.paused) {
      if (!audio.src) {
        playTrack(track, queueRef.current);
        return;
      }
      setIsPlaying(true);
      audio
        .play()
        .then(() => {
          setIsPlaying(true);
          setStatusMsg(null);
        })
        .catch((err: unknown) => {
          const errName = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
          if (errName !== 'AbortError') {
            setIsPlaying(false);
          }
        });
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }, [playTrack]);

  const handleNext = useCallback(() => {
    if (!currentTrack || queue.length === 0) return;
    if (shuffle && queue.length > 1) {
      const others = queue.filter((t) => t.id !== currentTrack.id);
      const next = others[Math.floor(Math.random() * others.length)];
      if (next) playTrack(next, queue);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const nextIdx = idx + 1;
    if (nextIdx < queue.length) {
      playTrack(queue[nextIdx], queue);
    } else if (repeat) {
      playTrack(queue[0], queue);
    } else {
      setIsPlaying(false);
    }
  }, [currentTrack, queue, shuffle, repeat, playTrack]);

  const handlePrev = useCallback(() => {
    if (!currentTrack || queue.length === 0) return;
    const audio = audioRef.current;
    if (currentTime > 3 && audio) {
      audio.currentTime = 0;
      setCurrentTime(0);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    const prevIdx = idx > 0 ? idx - 1 : queue.length - 1;
    playTrack(queue[prevIdx], queue);
  }, [currentTrack, queue, currentTime, playTrack]);

  handleNextRef.current = handleNext;

  // MediaSession API integration for lock-screen & media keyboard controls
  useEffect(() => {
    if (!currentTrack || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album || 'Blueify',
        artwork: currentTrack.thumb
          ? [
              { src: currentTrack.thumb, sizes: '96x96', type: 'image/jpeg' },
              { src: currentTrack.thumb, sizes: '256x256', type: 'image/jpeg' },
              { src: currentTrack.thumb, sizes: '512x512', type: 'image/jpeg' },
            ]
          : [],
      });
      navigator.mediaSession.setActionHandler('play', () => {
        setIsPlaying(true);
        void audioRef.current?.play();
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        audioRef.current?.pause();
        setIsPlaying(false);
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        handlePrev();
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        handleNext();
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number' && audioRef.current) {
          audioRef.current.currentTime = details.seekTime;
          setCurrentTime(details.seekTime);
        }
      });
    } catch {
      // ignore
    }
  }, [currentTrack, handlePrev, handleNext]);

  // Sync volume and mute to native HTML5 <audio>
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = muted ? 0 : volume;
    audio.muted = muted;
  }, [volume, muted]);

  // Detect likely video intro offset when stream duration exceeds studio LRCLIB duration
  const effectiveDurForSync = duration > 0 ? duration : currentTrack?.durationSec || 0;
  const detectedIntroOffset = useMemo(() => {
    if (!lyricsDuration || !effectiveDurForSync) return 0;
    const diff = effectiveDurForSync - lyricsDuration;
    if (diff >= 2 && diff <= 45) return Math.round(diff * 2) / 2;
    return 0;
  }, [lyricsDuration, effectiveDurForSync]);

  const hasCustomOffset = Boolean(currentTrack && Object.prototype.hasOwnProperty.call(lyricOffsets, currentTrack.id));
  const activeLyricOffset = currentTrack
    ? hasCustomOffset
      ? lyricOffsets[currentTrack.id]
      : detectedIntroOffset
    : 0;

  const nudgeLyricOffset = (delta: number) => {
    if (!currentTrack) return;
    setLyricOffsets((prev) => ({
      ...prev,
      [currentTrack.id]: Math.round(((hasCustomOffset ? prev[currentTrack.id] : detectedIntroOffset) + delta) * 10) / 10,
    }));
  };

  const resetLyricOffset = () => {
    if (!currentTrack) return;
    setLyricOffsets((prev) => {
      const next = { ...prev };
      delete next[currentTrack.id];
      return next;
    });
  };

  // Active lyric line index + auto-scroll using smooth 60fps interpolated time + offset
  const activeLyricIndex = useMemo(() => {
    if (!syncedLyrics.length) return -1;
    const lyricClock = smoothTime - activeLyricOffset;
    let idx = -1;
    for (let i = 0; i < syncedLyrics.length; i++) {
      if (lyricClock >= syncedLyrics[i].time) idx = i;
      else break;
    }
    return idx;
  }, [syncedLyrics, smoothTime, activeLyricOffset]);

  useEffect(() => {
    if (view !== 'player' || activeLyricIndex < 0) return;
    const el = lyricLineRefs.current[activeLyricIndex];
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeLyricIndex, view]);

  const handleSeek = (nextTime: number) => {
    const clamped = Math.max(0, nextTime);
    syncAnchorRef.current = { time: clamped, perf: performance.now() };
    setCurrentTime(clamped);
    setSmoothTime(clamped);
    if (audioRef.current) {
      audioRef.current.currentTime = clamped;
    }
  };

  const toggleLike = (track: BlueifyTrack) => {
    setLikedTracks((prev) =>
      prev.some((t) => t.id === track.id) ? prev.filter((t) => t.id !== track.id) : [track, ...prev]
    );
  };

  const handleCreatePlaylist = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPlaylistName.trim();
    if (!name) return;
    const pl: BlueifyPlaylist = { id: `pl-${Date.now()}`, name, tracks: [] };
    setPlaylists((prev) => [...prev, pl]);
    setNewPlaylistName('');
    setCreatingPlaylist(false);
    setActivePlaylistId(pl.id);
    setView('playlist');
  };

  const addTrackToPlaylist = (playlistId: string, track: BlueifyTrack) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId && !pl.tracks.some((t) => t.id === track.id)
          ? { ...pl, tracks: [...pl.tracks, track] }
          : pl
      )
    );
    setPlaylistPickerTrack(null);
  };

  const removeTrackFromPlaylist = (playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((pl) =>
        pl.id === playlistId ? { ...pl, tracks: pl.tracks.filter((t) => t.id !== trackId) } : pl
      )
    );
  };

  const deletePlaylist = (playlistId: string) => {
    setPlaylists((prev) => prev.filter((pl) => pl.id !== playlistId));
    if (activePlaylistId === playlistId) {
      setActivePlaylistId(null);
      setView('browse');
    }
  };

  const handleLocalUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const added: BlueifyTrack[] = files.map((file) => {
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      const parts = cleanName.split(/\s+[-–—]\s+/);
      const artist = parts.length > 1 ? parts[0].trim() : 'Local Audio';
      const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : cleanName;
      return {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        source: 'local',
        title,
        artist,
        duration: '',
        durationSec: 0,
        thumb: '',
        audioUrl: URL.createObjectURL(file),
      };
    });
    setLocalTracks((prev) => [...added, ...prev]);
    setView('local');
    if (added[0]) playTrack(added[0], [...added, ...localTracks]);
    e.target.value = '';
  };

  const openView = (next: BlueifyView) => {
    if (next !== 'player') prevViewRef.current = next;
    setView(next);
    if (next === 'search') {
      window.setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  };

  const toggleNowPlaying = () => {
    if (!currentTrack) return;
    if (view === 'player') {
      setView(prevViewRef.current === 'player' ? 'browse' : prevViewRef.current);
    } else {
      prevViewRef.current = view;
      setView('player');
    }
  };

  const activePlaylist = playlists.find((p) => p.id === activePlaylistId) || null;
  const effectiveDur = duration > 0 ? duration : currentTrack?.durationSec || 0;

  const renderTrackRow = (
    track: BlueifyTrack,
    list: BlueifyTrack[],
    idx: number,
    onRemove?: () => void
  ) => {
    const active = currentTrack?.id === track.id;
    const liked = likedIds.has(track.id);
    return (
      <div
        key={`${track.id}-${idx}`}
        className={`group flex items-center gap-3 px-3 py-2 rounded-lg transition-colors ${
          active ? 'bg-sky-500/15' : 'hover:bg-white/[0.06]'
        }`}
      >
        <button
          type="button"
          onClick={() => (active ? togglePlayPause() : playTrack(track, list))}
          className="relative w-10 h-10 rounded-md overflow-hidden bg-[#101829] shrink-0 flex items-center justify-center"
        >
          {track.thumb ? (
            <img src={track.thumb} alt={track.title} className="w-full h-full object-cover" loading="lazy" />
          ) : (
            <Music2 className="w-4 h-4 text-sky-400" />
          )}
          <div
            className={`absolute inset-0 bg-black/50 flex items-center justify-center transition-opacity ${
              active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {active && isPlaying ? (
              <Pause className="w-4 h-4 text-white fill-current" />
            ) : (
              <Play className="w-4 h-4 text-white fill-current ml-0.5" />
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => playTrack(track, list)}
          className="min-w-0 flex-1 text-left"
        >
          <p className={`text-sm font-semibold truncate ${active ? 'text-sky-400' : 'text-white'}`}>
            {track.title}
          </p>
          <p className="text-xs text-slate-400 truncate">{track.artist}</p>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => toggleLike(track)}
            aria-label={liked ? 'Unlike' : 'Like'}
            className={`p-1.5 rounded-md transition-colors ${
              liked ? 'text-sky-400' : 'text-slate-500 hover:text-white opacity-0 group-hover:opacity-100'
            }`}
          >
            <Heart className={`w-4 h-4 ${liked ? 'fill-current' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setPlaylistPickerTrack(track)}
            aria-label="Add to playlist"
            className="p-1.5 rounded-md text-slate-500 hover:text-white opacity-0 group-hover:opacity-100 transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label="Remove track"
              className="p-1.5 rounded-md text-slate-500 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <span className="w-11 text-right text-xs font-mono text-slate-500">
            {track.duration || (track.durationSec ? formatTime(track.durationSec) : '')}
          </span>
        </div>
      </div>
    );
  };

  if (playerMode === 'bikesense_raw') {
    return (
      <div className="relative h-[calc(100vh-4rem)] flex flex-col bg-[#070b14] text-slate-100 overflow-hidden">
        <div className="h-10 px-4 bg-[#0c1220] border-b border-white/[0.08] flex items-center justify-between shrink-0 z-10">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-xs font-semibold text-sky-400">
              Original Bikesense Music App (Direct HTML / JS / CSS from bikesense.org)
            </span>
          </div>
          <button
            type="button"
            onClick={() => setPlayerMode('blueify')}
            className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-lg bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 transition-colors"
          >
            Switch to Blueify UI
          </button>
        </div>
        <iframe
          src="/pages/music.html"
          title="Bikesense Music App"
          className="flex-1 w-full h-full border-0 bg-transparent"
          allow="autoplay; encrypted-media"
        />
      </div>
    );
  }

  return (
    <div className="relative h-[calc(100vh-4rem)] flex flex-col bg-[#070b14] text-slate-100 overflow-hidden">
      {/* Native HTML5 audio element managed imperatively (no React src conflict) */}
      <audio
        ref={audioRef}
        preload="auto"
        playsInline
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
          setStatusMsg(null);
        }}
        onPlaying={() => {
          switchingRef.current = false;
          setIsPlaying(true);
          setStatusMsg(null);
        }}
        onPause={() => {
          if (!switchingRef.current) {
            setIsPlaying(false);
          }
        }}
        onEnded={() => {
          if (repeatRef.current) {
            if (audioRef.current) {
              audioRef.current.currentTime = 0;
              void audioRef.current.play();
            }
          } else {
            handleNextRef.current();
          }
        }}
        onError={() => {
          if (switchingRef.current || !audioRef.current?.getAttribute('src')) return;
          setStatusMsg("Couldn't stream audio track — try another or skip.");
          setIsPlaying(false);
        }}
        className="hidden"
      />

      {/* Main Blueify Shell (matches bikesense music sidebar + main layout) */}
      <div className="flex-1 min-h-0 flex">
        {/* Sidebar */}
        <aside className="w-[220px] shrink-0 border-r border-white/[0.08] py-5 px-4 flex flex-col gap-1 overflow-y-auto hidden md:flex">
          <div className="px-3 pb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-sky-500/20 border border-sky-400/40 flex items-center justify-center">
                <Music2 className="w-4 h-4 text-sky-400" />
              </div>
              <span className="text-[16px] font-extrabold tracking-tight text-white">Blueify</span>
            </div>
            <button
              type="button"
              onClick={() => setPlayerMode('bikesense_raw')}
              title="Open exact bikesense.org player"
              className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-sky-400 hover:text-sky-300 transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>

          <nav className="flex flex-col gap-0.5">
            {(
              [
                { id: 'browse', label: 'Home', icon: Home },
                { id: 'search', label: 'Search', icon: Search },
                { id: 'library', label: 'Liked Songs', icon: Library },
                { id: 'local', label: 'Local Files', icon: Upload },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = view === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => openView(id)}
                  className={`relative w-full text-left flex items-center gap-2.5 px-3.5 py-2 text-[13.5px] font-medium transition-colors ${
                    active ? 'text-white' : 'text-white/55 hover:text-white/90'
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[2px] h-5 rounded bg-sky-400" />
                  )}
                  <Icon className={`w-4 h-4 ${active ? 'text-sky-400' : ''}`} />
                  <span>{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="h-px bg-white/[0.08] my-3" />

          <div className="flex items-center justify-between px-2.5 pb-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
              Playlists
            </span>
            <button
              type="button"
              onClick={() => setCreatingPlaylist((v) => !v)}
              className="h-6 px-1.5 rounded text-[11px] font-semibold text-white/50 hover:text-white hover:bg-white/[0.08] flex items-center gap-1 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {creatingPlaylist && (
            <form onSubmit={handleCreatePlaylist} className="px-1 pb-2 flex flex-col gap-1.5">
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="Playlist name..."
                autoFocus
                className="w-full h-8 px-2.5 rounded-md bg-white/[0.07] border border-white/[0.1] text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
              <div className="flex gap-1.5">
                <button
                  type="submit"
                  className="flex-1 h-7 rounded-md bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold"
                >
                  Create
                </button>
                <button
                  type="button"
                  onClick={() => setCreatingPlaylist(false)}
                  className="px-2 h-7 rounded-md bg-white/[0.06] text-xs text-slate-300"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="flex-1 overflow-y-auto space-y-0.5">
            {playlists.length === 0 ? (
              <p className="px-2.5 pt-1 text-xs text-white/35">No playlists yet.</p>
            ) : (
              playlists.map((pl) => {
                const active = view === 'playlist' && activePlaylistId === pl.id;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      setActivePlaylistId(pl.id);
                      openView('playlist');
                    }}
                    className={`relative w-full text-left flex items-center justify-between px-3 py-1.5 rounded-md text-[13px] truncate transition-colors ${
                      active ? 'text-white bg-white/[0.08]' : 'text-white/55 hover:text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="truncate">{pl.name}</span>
                    <span className="text-[11px] text-white/30 ml-2">{pl.tracks.length}</span>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Main Content */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {/* Topbar (hidden in full-screen player mode) */}
          {view !== 'player' && (
            <div className="shrink-0 h-16 px-4 sm:px-6 border-b border-white/[0.07] flex items-center gap-3">
              {/* Mobile nav pills */}
              <div className="flex md:hidden items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => openView('browse')}
                  className={`p-2 rounded-lg ${view === 'browse' ? 'bg-sky-500/20 text-sky-400' : 'text-slate-400'}`}
                >
                  <Home className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => openView('library')}
                  className={`p-2 rounded-lg ${view === 'library' ? 'bg-sky-500/20 text-sky-400' : 'text-slate-400'}`}
                >
                  <Library className="w-4 h-4" />
                </button>
              </div>

              <div className="relative flex-1 max-w-xl">
                <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onFocus={() => {
                    if (view !== 'search') openView('search');
                  }}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (view !== 'search') openView('search');
                  }}
                  placeholder="Search songs, artists, and albums..."
                  className="w-full h-10 pl-10 pr-9 rounded-full bg-white/[0.07] border border-white/[0.08] text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={() => setPlayerMode('bikesense_raw')}
                title="Open exact bikesense.org Music UI"
                className="h-9 px-2.5 sm:px-3 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 text-xs font-semibold text-sky-300 flex items-center gap-1.5 shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Original UI</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-semibold text-slate-200 flex items-center gap-1.5 shrink-0"
              >
                <Upload className="w-3.5 h-3.5 text-sky-400" />
                <span className="hidden sm:inline">Upload Audio</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*"
                multiple
                onChange={handleLocalUpload}
                className="hidden"
              />
            </div>
          )}

          {/* Scrollable View Body */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-7 py-6">
            {/* VIEW: BROWSE / HOME */}
            {view === 'browse' && (
              <div className="space-y-9 pb-6">
                {homeLoading ? (
                  <div className="space-y-8">
                    {[0, 1].map((g) => (
                      <div key={g} className="space-y-3">
                        <div className="h-6 w-40 rounded bg-white/[0.07] animate-pulse" />
                        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
                          {Array.from({ length: 6 }).map((_, i) => (
                            <div key={i} className="aspect-square rounded-xl bg-white/[0.05] animate-pulse" />
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : homeError ? (
                  <div className="py-20 text-center space-y-3">
                    <AlertCircle className="w-8 h-8 text-sky-400 mx-auto" />
                    <p className="text-slate-300 text-sm">{homeError}</p>
                    <button
                      type="button"
                      onClick={() => void fetchHome()}
                      className="px-4 py-2 rounded-lg bg-sky-500 text-slate-950 text-xs font-bold"
                    >
                      Retry
                    </button>
                  </div>
                ) : (
                  sections.map((sec) => {
                    if (sec.section === 'New Releases') {
                      return (
                        <section key={sec.section} className="space-y-3">
                          <h2 className="text-xl font-bold tracking-tight text-white">New Tracks</h2>
                          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                            {sec.tracks.slice(0, 9).map((t, i) => (
                              <div key={`${t.id}-${i}`} className="bg-white/[0.03] rounded-xl border border-white/[0.05]">
                                {renderTrackRow(t, sec.tracks, i)}
                              </div>
                            ))}
                          </div>
                        </section>
                      );
                    }
                    return (
                      <CarouselSection
                        key={sec.section}
                        title={sec.section}
                        tracks={sec.tracks}
                        currentId={currentTrack?.id || null}
                        isPlaying={isPlaying}
                        onPlay={(track) => playTrack(track, sec.tracks)}
                      />
                    );
                  })
                )}
              </div>
            )}

            {/* VIEW: SEARCH */}
            {view === 'search' && (
              <div className="max-w-4xl space-y-4">
                <h2 className="text-xl font-bold text-white">
                  {searchQuery.trim() ? `Results for "${searchQuery.trim()}"` : 'Search Blueify'}
                </h2>
                {!searchQuery.trim() ? (
                  <p className="text-sm text-slate-400">
                    Type a song, artist, or album in the search bar above.
                  </p>
                ) : searching ? (
                  <div className="py-12 flex items-center gap-2 text-slate-400 text-sm">
                    <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                    <span>Searching songs...</span>
                  </div>
                ) : searchResults.length === 0 ? (
                  <p className="text-sm text-slate-400 py-8">No songs found. Try another search.</p>
                ) : (
                  <div className="space-y-0.5">
                    {searchResults.map((t, i) => renderTrackRow(t, searchResults, i))}
                  </div>
                )}
              </div>
            )}

            {/* VIEW: LIKED SONGS */}
            {view === 'library' && (
              <div className="max-w-4xl space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-2xl font-extrabold text-white">Liked Songs</h2>
                    <p className="text-xs text-slate-400 mt-0.5">{likedTracks.length} saved tracks</p>
                  </div>
                  {likedTracks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => playTrack(likedTracks[0], likedTracks)}
                      className="h-9 px-4 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" /> Play All
                    </button>
                  )}
                </div>
                {likedTracks.length === 0 ? (
                  <p className="text-sm text-slate-400 py-10">
                    Click the heart on any song to save it to your Blueify library.
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {likedTracks.map((t, i) => renderTrackRow(t, likedTracks, i))}
                  </div>
                )}
              </div>
            )}

            {/* VIEW: LOCAL FILES */}
            {view === 'local' && (
              <div className="max-w-4xl space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-2xl font-extrabold text-white">Local Audio Files</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Upload MP3, WAV, OGG, M4A, or FLAC files to play directly inside Blueify.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-9 px-4 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" /> Add Files
                  </button>
                </div>
                {localTracks.length === 0 ? (
                  <div className="py-16 text-center rounded-2xl border border-dashed border-white/[0.12] bg-white/[0.02]">
                    <Music2 className="w-8 h-8 text-sky-400/60 mx-auto mb-2" />
                    <p className="text-sm text-slate-300">No local tracks uploaded yet.</p>
                  </div>
                ) : (
                  <div className="space-y-0.5">
                    {localTracks.map((t, i) =>
                      renderTrackRow(t, localTracks, i, () =>
                        setLocalTracks((prev) => prev.filter((x) => x.id !== t.id))
                      )
                    )}
                  </div>
                )}
              </div>
            )}

            {/* VIEW: PLAYLIST */}
            {view === 'playlist' && activePlaylist && (
              <div className="max-w-4xl space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">
                      Playlist
                    </p>
                    <h2 className="text-2xl font-extrabold text-white">{activePlaylist.name}</h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {activePlaylist.tracks.length} tracks
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {activePlaylist.tracks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => playTrack(activePlaylist.tracks[0], activePlaylist.tracks)}
                        className="h-9 px-4 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" /> Play
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => deletePlaylist(activePlaylist.id)}
                      className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-rose-500/20 text-xs font-semibold text-slate-300 hover:text-rose-300"
                    >
                      Delete
                    </button>
                  </div>
                </div>
                {activePlaylist.tracks.length === 0 ? (
                  <p className="text-sm text-slate-400 py-10">
                    This playlist is empty. Click the + button on any song to add it here.
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {activePlaylist.tracks.map((t, i) =>
                      renderTrackRow(t, activePlaylist.tracks, i, () =>
                        removeTrackFromPlaylist(activePlaylist.id, t.id)
                      )
                    )}
                  </div>
                )}
              </div>
            )}

            {/* VIEW: FULL-SCREEN NOW PLAYING + SYNCED LYRICS */}
            {view === 'player' && currentTrack && (
              <div className="h-full flex flex-col lg:flex-row items-center lg:items-stretch justify-center gap-8 max-w-6xl mx-auto">
                <div className="lg:w-[380px] shrink-0 flex flex-col items-center lg:items-start justify-center gap-4">
                  <button
                    type="button"
                    onClick={toggleNowPlaying}
                    className="self-start text-xs font-semibold text-slate-400 hover:text-white flex items-center gap-1 mb-1"
                  >
                    <ChevronLeft className="w-4 h-4" /> Back
                  </button>
                  <div className="w-64 h-64 sm:w-80 sm:h-80 rounded-2xl overflow-hidden bg-[#101829] shadow-2xl border border-white/[0.08] flex items-center justify-center">
                    {currentTrack.thumb ? (
                      <img
                        src={currentTrack.thumb}
                        alt={currentTrack.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Music2 className="w-16 h-16 text-sky-400/60" />
                    )}
                  </div>
                  <div className="text-center lg:text-left w-full">
                    <h2 className="text-2xl font-extrabold text-white leading-tight truncate">
                      {currentTrack.title}
                    </h2>
                    <p className="text-sm text-sky-300/80 font-medium mt-1 truncate">
                      {currentTrack.artist}
                    </p>
                  </div>
                </div>

                {/* Live Synced Lyrics Panel */}
                <div className="flex-1 min-w-0 max-h-[60vh] lg:max-h-full overflow-y-auto px-2 py-6 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-400">
                      <Mic2 className="w-4 h-4" />
                      <span>Lyrics</span>
                    </div>
                    {syncedLyrics.length > 0 && (
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold">
                        <span className="text-slate-500 hidden sm:inline">Sync</span>
                        <button
                          type="button"
                          onClick={() => nudgeLyricOffset(-0.5)}
                          title="Make lyrics appear 0.5s earlier"
                          className="h-6 px-2 rounded-md bg-white/[0.06] hover:bg-white/[0.14] text-slate-200 font-mono"
                        >
                          -0.5s
                        </button>
                        <span className="min-w-[44px] text-center font-mono text-sky-300">
                          {activeLyricOffset >= 0 ? `+${activeLyricOffset.toFixed(1)}s` : `${activeLyricOffset.toFixed(1)}s`}
                        </span>
                        <button
                          type="button"
                          onClick={() => nudgeLyricOffset(0.5)}
                          title="Delay lyrics by 0.5s (for song intros)"
                          className="h-6 px-2 rounded-md bg-white/[0.06] hover:bg-white/[0.14] text-slate-200 font-mono"
                        >
                          +0.5s
                        </button>
                        {(hasCustomOffset || detectedIntroOffset > 0) && (
                          <button
                            type="button"
                            onClick={hasCustomOffset ? resetLyricOffset : () => nudgeLyricOffset(-detectedIntroOffset)}
                            className="h-6 px-2 rounded-md bg-sky-500/15 hover:bg-sky-500/25 text-sky-300"
                          >
                            {hasCustomOffset ? 'Auto' : '0s'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  {lyricsLoading ? (
                    <div className="flex items-center gap-2 text-slate-400 text-sm py-8">
                      <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                      <span>Finding synced lyrics...</span>
                    </div>
                  ) : syncedLyrics.length > 0 ? (
                    <div className="space-y-3 pb-24">
                      {syncedLyrics.map((line, idx) => {
                        const active = idx === activeLyricIndex;
                        const past = activeLyricIndex > idx;
                        return (
                          <button
                            key={`${line.time}-${idx}`}
                            ref={(el) => {
                              lyricLineRefs.current[idx] = el;
                            }}
                            type="button"
                            onClick={() => handleSeek(line.time + activeLyricOffset)}
                            className={`block w-full text-left transition-all duration-150 leading-snug ${
                              active
                                ? 'text-2xl sm:text-3xl font-extrabold text-white scale-[1.01] origin-left'
                                : past
                                  ? 'text-lg sm:text-xl font-semibold text-white/40 hover:text-white/75'
                                  : 'text-lg sm:text-xl font-semibold text-white/55 hover:text-white/85'
                            }`}
                          >
                            {line.text}
                          </button>
                        );
                      })}
                    </div>
                  ) : plainLyrics ? (
                    <div className="whitespace-pre-line text-base sm:text-lg leading-relaxed text-white/75 pb-20">
                      {plainLyrics}
                    </div>
                  ) : (
                    <p className="text-sm text-slate-400 py-8">
                      No lyrics available for this track yet.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Queue Drawer */}
      {showQueue && (
        <div className="absolute right-4 bottom-24 z-30 w-80 max-h-80 rounded-xl bg-[#0b1222]/95 backdrop-blur-md border border-white/[0.1] shadow-2xl flex flex-col overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-white/[0.08] flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
              Queue ({queue.length})
            </span>
            <button
              type="button"
              onClick={() => setShowQueue(false)}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-y-auto p-1.5 space-y-0.5">
            {queue.length === 0 ? (
              <p className="text-xs text-slate-400 p-3">Queue is empty.</p>
            ) : (
              queue.map((t, i) => (
                <button
                  key={`${t.id}-q-${i}`}
                  type="button"
                  onClick={() => playTrack(t, queue)}
                  className={`w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
                    currentTrack?.id === t.id
                      ? 'bg-sky-500/20 text-sky-300 font-semibold'
                      : 'text-slate-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <span className="truncate flex-1">{t.title}</span>
                  <span className="text-[11px] text-slate-500 truncate max-w-[90px]">{t.artist}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Playlist Picker Modal */}
      {playlistPickerTrack && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPlaylistPickerTrack(null)}
        >
          <div
            className="w-full max-w-xs rounded-2xl bg-[#0e1526] border border-white/[0.12] p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Add to playlist</h3>
              <button
                type="button"
                onClick={() => setPlaylistPickerTrack(null)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-400 truncate">{playlistPickerTrack.title}</p>
            {playlists.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">Create a playlist in the sidebar first.</p>
            ) : (
              <div className="space-y-1 max-h-56 overflow-y-auto">
                {playlists.map((pl) => {
                  const has = pl.tracks.some((t) => t.id === playlistPickerTrack.id);
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => addTrackToPlaylist(pl.id, playlistPickerTrack)}
                      className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-xs font-semibold text-white"
                    >
                      <span className="truncate">{pl.name}</span>
                      {has && <Check className="w-3.5 h-3.5 text-sky-400" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Sleek Bottom Pure-Audio Player Bar */}
      <footer className="shrink-0 h-[84px] px-3 sm:px-5 bg-[#060a12]/95 backdrop-blur-md border-t border-white/[0.08] flex items-center justify-between gap-3">
        {/* Track Info */}
        <div className="flex items-center gap-3 min-w-0 w-[30%] max-w-[300px]">
          <button
            type="button"
            disabled={!currentTrack}
            onClick={toggleNowPlaying}
            className="w-12 h-12 rounded-lg overflow-hidden bg-[#101829] shrink-0 flex items-center justify-center border border-white/[0.08]"
          >
            {currentTrack?.thumb ? (
              <img src={currentTrack.thumb} alt={currentTrack.title} className="w-full h-full object-cover" />
            ) : (
              <Music2 className="w-5 h-5 text-sky-400/70" />
            )}
          </button>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              disabled={!currentTrack}
              onClick={toggleNowPlaying}
              className="block text-left text-[13.5px] font-bold text-white truncate max-w-full hover:underline"
            >
              {currentTrack ? currentTrack.title : 'Nothing playing'}
            </button>
            <p className="text-xs text-slate-400 truncate">
              {statusMsg || currentTrack?.artist || 'Pick any song to start listening'}
            </p>
          </div>
          {currentTrack && (
            <button
              type="button"
              onClick={() => toggleLike(currentTrack)}
              aria-label="Like current track"
              className={`hidden sm:block p-1.5 rounded-md ${
                likedIds.has(currentTrack.id) ? 'text-sky-400' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Heart className={`w-4 h-4 ${likedIds.has(currentTrack.id) ? 'fill-current' : ''}`} />
            </button>
          )}
        </div>

        {/* Center Transport + Seek */}
        <div className="flex-1 max-w-xl flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-3 sm:gap-4">
            <button
              type="button"
              onClick={() => setShuffle((v) => !v)}
              aria-label="Shuffle"
              className={`hidden sm:block transition-colors ${
                shuffle ? 'text-sky-400' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!currentTrack}
              onClick={handlePrev}
              aria-label="Previous"
              className="text-slate-300 hover:text-white disabled:opacity-30"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>
            <button
              type="button"
              disabled={!currentTrack}
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="w-9 h-9 rounded-full bg-white hover:bg-sky-100 text-slate-950 flex items-center justify-center disabled:opacity-40 transition-transform active:scale-95"
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 fill-current" />
              ) : (
                <Play className="w-4 h-4 fill-current ml-0.5" />
              )}
            </button>
            <button
              type="button"
              disabled={!currentTrack}
              onClick={handleNext}
              aria-label="Next"
              className="text-slate-300 hover:text-white disabled:opacity-30"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>
            <button
              type="button"
              onClick={() => setRepeat((v) => !v)}
              aria-label="Repeat"
              className={`hidden sm:block transition-colors ${
                repeat ? 'text-sky-400' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Repeat className="w-4 h-4" />
            </button>
          </div>

          <div className="w-full flex items-center gap-2 text-[11px] font-mono text-slate-400">
            <span className="w-9 text-right">{formatTime(currentTime)}</span>
            <input
              type="range"
              min={0}
              max={effectiveDur > 0 ? effectiveDur : 100}
              step={0.5}
              value={Math.min(currentTime, effectiveDur > 0 ? effectiveDur : 100)}
              disabled={!currentTrack}
              onChange={(e) => handleSeek(Number(e.target.value))}
              className="flex-1 h-1 accent-sky-400 cursor-pointer"
            />
            <span className="w-9">{formatTime(effectiveDur)}</span>
          </div>
        </div>

        {/* Right Controls */}
        <div className="hidden sm:flex items-center justify-end gap-2 w-[26%] max-w-[220px]">
          <button
            type="button"
            disabled={!currentTrack}
            onClick={toggleNowPlaying}
            title="Lyrics / Now Playing"
            className={`p-2 rounded-lg transition-colors ${
              view === 'player' ? 'text-sky-400 bg-sky-500/15' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Mic2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowQueue((v) => !v)}
            title="Queue"
            className={`p-2 rounded-lg transition-colors ${
              showQueue ? 'text-sky-400 bg-sky-500/15' : 'text-slate-400 hover:text-white'
            }`}
          >
            <ListMusic className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setMuted((v) => !v)}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="p-2 rounded-lg text-slate-400 hover:text-white"
          >
            {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={muted ? 0 : volume}
            onChange={(e) => {
              setMuted(false);
              setVolume(Number(e.target.value));
            }}
            className="w-20 h-1 accent-sky-400 cursor-pointer"
          />
        </div>
      </footer>
    </div>
  );
};

interface CarouselSectionProps {
  title: string;
  tracks: BlueifyTrack[];
  currentId: string | null;
  isPlaying: boolean;
  onPlay: (track: BlueifyTrack) => void;
}

const CarouselSection: React.FC<CarouselSectionProps> = ({
  title,
  tracks,
  currentId,
  isPlaying,
  onPlay,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);

  const scrollByDir = (dir: number) => {
    scrollerRef.current?.scrollBy({ left: dir * 480, behavior: 'smooth' });
  };

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold tracking-tight text-white">{title}</h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => scrollByDir(-1)}
            aria-label="Scroll left"
            className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-slate-300 flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollByDir(1)}
            aria-label="Scroll right"
            className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-white/[0.14] text-slate-300 flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="flex gap-3.5 overflow-x-auto no-scrollbar pb-1"
      >
        {tracks.map((track) => {
          const active = currentId === track.id;
          return (
            <button
              key={track.id}
              type="button"
              onClick={() => onPlay(track)}
              className="group w-[156px] sm:w-[172px] shrink-0 text-left space-y-2 focus:outline-none"
            >
              <div className="relative aspect-square w-full rounded-xl overflow-hidden bg-[#101829] border border-white/[0.07]">
                {track.thumb ? (
                  <img
                    src={track.thumb}
                    alt={track.title}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Music2 className="w-8 h-8 text-sky-400/50" />
                  </div>
                )}
                <div
                  className={`absolute right-2.5 bottom-2.5 w-10 h-10 rounded-full bg-sky-500 text-slate-950 shadow-xl flex items-center justify-center transition-all ${
                    active
                      ? 'opacity-100 translate-y-0'
                      : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0'
                  }`}
                >
                  {active && isPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </div>
              </div>
              <div className="px-0.5">
                <p className={`text-[13px] font-semibold truncate ${active ? 'text-sky-400' : 'text-white'}`}>
                  {track.title}
                </p>
                <p className="text-xs text-slate-400 truncate">{track.artist}</p>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
