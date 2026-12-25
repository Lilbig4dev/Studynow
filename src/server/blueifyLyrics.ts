export interface LrclibCandidate {
  id?: number;
  trackName?: string | null;
  artistName?: string | null;
  albumName?: string | null;
  duration?: number | null;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

export interface BlueifyLyricsPayload {
  syncedLyrics: string | null;
  plainLyrics: string | null;
  duration: number | null;
}

export function cleanLyricsTextFragment(raw: string): string {
  return String(raw || '')
    .replace(/\s*\((?:feat\.?|ft\.?|featuring|with|prod\.?|official\s*(?:audio|video|lyric\s*video|visualizer|music\s*video)|lyrics?|explicit|clean|slowed|reverb|sped\s*up|remix|version)[^)]*\)/gi, ' ')
    .replace(/\s*\[[^\]]*(?:official|audio|video|lyric|visualizer|explicit|clean|hd|4k|feat\.?|ft\.?)[^\]]*\]/gi, ' ')
    .replace(/\s+-\s*(?:Topic|Official\s*(?:Audio|Video)|VEVO)\b.*$/i, '')
    .replace(/\b(?:feat\.?|ft\.?|featuring)\s+[^,&\-–]+/gi, ' ')
    .replace(/[“”"']/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanLyricsSearchQuery(artist: string, title: string): {
  artist: string;
  title: string;
} {
  let cleanArtist = cleanLyricsTextFragment(artist)
    .split(/\s*(?:,|&|\+|×|\bx\b|\/)\s*/i)[0]
    ?.trim() || '';
  cleanArtist = cleanArtist.replace(/\s+-\s*Topic$/i, '').trim();

  let cleanTitle = cleanLyricsTextFragment(title);
  // If title is in "Artist - Track" format and we already have an artist, strip duplicate prefix
  if (cleanArtist && cleanTitle.includes(' - ')) {
    const [prefix, ...rest] = cleanTitle.split(' - ');
    if (
      prefix &&
      rest.length > 0 &&
      normalizeMatchTokens(prefix).some((tok) => normalizeMatchTokens(cleanArtist).includes(tok))
    ) {
      cleanTitle = rest.join(' - ').trim();
    }
  }

  return {
    artist: cleanArtist || artist.trim(),
    title: cleanTitle || title.trim(),
  };
}

export function normalizeMatchTokens(raw: string): string[] {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0 && !['the', 'a', 'an', 'official', 'audio', 'video', 'lyrics'].includes(t));
}

function tokenOverlapRatio(queryStr: string, candidateStr: string): number {
  const qTokens = normalizeMatchTokens(queryStr);
  const cTokens = normalizeMatchTokens(candidateStr);
  if (qTokens.length === 0 || cTokens.length === 0) return 0;
  const cSet = new Set(cTokens);
  let hits = 0;
  for (const t of qTokens) {
    if (cSet.has(t)) hits++;
  }
  return hits / qTokens.length;
}

export function scoreLrclibCandidate(
  candidate: LrclibCandidate,
  artist: string,
  title: string,
  targetDurationSec = 0
): number {
  if (!candidate || (!candidate.syncedLyrics && !candidate.plainLyrics)) return -1000;

  const cleaned = cleanLyricsSearchQuery(artist, title);
  const titleScore = Math.max(
    tokenOverlapRatio(cleaned.title, candidate.trackName || ''),
    tokenOverlapRatio(title, candidate.trackName || '')
  );
  const artistScore = cleaned.artist
    ? Math.max(
        tokenOverlapRatio(cleaned.artist, candidate.artistName || ''),
        tokenOverlapRatio(artist, candidate.artistName || '')
      )
    : 0.5;

  let score = titleScore * 60 + artistScore * 35;

  const cTitleLower = (candidate.trackName || '').toLowerCase().trim();
  const qTitleLower = cleaned.title.toLowerCase().trim();
  if (cTitleLower && qTitleLower && cTitleLower === qTitleLower) {
    score += 20;
  }

  if (candidate.syncedLyrics) {
    score += 18;
  }

  if (targetDurationSec > 0 && typeof candidate.duration === 'number' && candidate.duration > 0) {
    const diff = Math.abs(candidate.duration - targetDurationSec);
    if (diff <= 3) score += 16;
    else if (diff <= 10) score += 8;
    else if (diff > 35) score -= Math.min(30, Math.floor((diff - 35) / 2));
  }

  return score;
}

export function selectBestLrclibCandidate(
  candidates: LrclibCandidate[],
  artist: string,
  title: string,
  targetDurationSec = 0
): LrclibCandidate | null {
  if (!Array.isArray(candidates) || candidates.length === 0) return null;
  let best: LrclibCandidate | null = null;
  let bestScore = 15; // Require at least reasonable title/artist relevance
  for (const cand of candidates) {
    const score = scoreLrclibCandidate(cand, artist, title, targetDurationSec);
    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }
  return best;
}

function formatLrcTimestamp(ms: number): string {
  const safeMs = Math.max(0, Math.round(ms));
  const mins = Math.floor(safeMs / 60000);
  const secs = Math.floor((safeMs % 60000) / 1000);
  const centis = Math.floor((safeMs % 1000) / 10);
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}]`;
}

export async function fetchBlueifyLyrics(
  artist: string,
  title: string,
  targetDurationSec = 0
): Promise<BlueifyLyricsPayload> {
  const clean = cleanLyricsSearchQuery(artist, title);
  const attempts: Array<{ track: string; artist: string }> = [];
  const seenAttempt = new Set<string>();
  const addAttempt = (t: string, a: string) => {
    const nt = t.trim();
    const na = a.trim();
    if (!nt) return;
    const key = `${na.toLowerCase()}::${nt.toLowerCase()}`;
    if (seenAttempt.has(key)) return;
    seenAttempt.add(key);
    attempts.push({ track: nt, artist: na });
  };

  addAttempt(title, artist);
  addAttempt(clean.title, clean.artist);
  if (clean.title !== title.trim()) {
    addAttempt(clean.title, '');
  }

  // 1. Exact LRCLIB /api/get lookup across raw & cleaned metadata
  for (const att of attempts) {
    try {
      const params = new URLSearchParams({ track_name: att.track });
      if (att.artist) params.set('artist_name', att.artist);
      if (targetDurationSec > 0) params.set('duration', String(Math.round(targetDurationSec)));
      const exactRes = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
        headers: { 'User-Agent': 'StudyMathBlueify/1.0' },
        signal: AbortSignal.timeout(5500),
      });
      if (exactRes.ok) {
        const d = (await exactRes.json()) as LrclibCandidate;
        if (d && (d.syncedLyrics || d.plainLyrics)) {
          return {
            syncedLyrics: d.syncedLyrics || null,
            plainLyrics: d.plainLyrics || null,
            duration: typeof d.duration === 'number' ? d.duration : null,
          };
        }
      }
    } catch {
      // try next strategy
    }
  }

  // 2. LRCLIB /api/search with similarity + duration scoring
  for (const att of attempts.slice(0, 2)) {
    try {
      const params = new URLSearchParams({ track_name: att.track });
      if (att.artist) params.set('artist_name', att.artist);
      const searchRes = await fetch(`https://lrclib.net/api/search?${params.toString()}`, {
        headers: { 'User-Agent': 'StudyMathBlueify/1.0' },
        signal: AbortSignal.timeout(6000),
      });
      if (searchRes.ok) {
        const arr = (await searchRes.json()) as LrclibCandidate[];
        const best = selectBestLrclibCandidate(arr, artist, title, targetDurationSec);
        if (best) {
          return {
            syncedLyrics: best.syncedLyrics || null,
            plainLyrics: best.plainLyrics || null,
            duration: typeof best.duration === 'number' ? best.duration : null,
          };
        }
      }

      const fallbackQ = encodeURIComponent(`${att.artist} ${att.track}`.trim());
      const qRes = await fetch(`https://lrclib.net/api/search?q=${fallbackQ}`, {
        headers: { 'User-Agent': 'StudyMathBlueify/1.0' },
        signal: AbortSignal.timeout(6000),
      });
      if (qRes.ok) {
        const arr = (await qRes.json()) as LrclibCandidate[];
        const best = selectBestLrclibCandidate(arr, artist, title, targetDurationSec);
        if (best) {
          return {
            syncedLyrics: best.syncedLyrics || null,
            plainLyrics: best.plainLyrics || null,
            duration: typeof best.duration === 'number' ? best.duration : null,
          };
        }
      }
    } catch {
      // continue to fallback
    }
  }

  // 3. Fallback to lyricsplus.binimum.org synced lyrics API (compatible with AM Lyrics)
  try {
    const params = new URLSearchParams({ title: clean.title });
    if (clean.artist) params.set('artist', clean.artist);
    if (targetDurationSec > 0) params.set('duration', String(Math.round(targetDurationSec)));
    const lpRes = await fetch(`https://lyricsplus.binimum.org/v2/lyrics/get?${params.toString()}`, {
      headers: { 'User-Agent': 'StudyMathBlueify/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (lpRes.ok) {
      const lpData = (await lpRes.json()) as {
        lyrics?: Array<{ time?: number; text?: string; words?: Array<{ text?: string }> }>;
      };
      if (Array.isArray(lpData.lyrics) && lpData.lyrics.length > 0) {
        const lrcLines: string[] = [];
        const plainLines: string[] = [];
        for (const line of lpData.lyrics) {
          const lineText = (
            line.text ||
            (Array.isArray(line.words) ? line.words.map((w) => w.text || '').join('') : '')
          ).trim();
          if (!lineText) continue;
          plainLines.push(lineText);
          if (typeof line.time === 'number' && Number.isFinite(line.time)) {
            lrcLines.push(`${formatLrcTimestamp(line.time)} ${lineText}`);
          }
        }
        if (lrcLines.length > 0 || plainLines.length > 0) {
          return {
            syncedLyrics: lrcLines.length > 0 ? lrcLines.join('\n') : null,
            plainLyrics: plainLines.length > 0 ? plainLines.join('\n') : null,
            duration: targetDurationSec > 0 ? Math.round(targetDurationSec) : null,
          };
        }
      }
    }
  } catch {
    // non-fatal
  }

  return { syncedLyrics: null, plainLyrics: null, duration: null };
}
