import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanLyricsSearchQuery,
  selectBestLrclibCandidate,
  type LrclibCandidate,
} from './blueifyLyrics.ts';

describe('blueifyLyrics helpers', () => {
  it('cleans featured artists and YouTube noise from search queries', () => {
    const cleaned = cleanLyricsSearchQuery(
      'Travis Scott - Topic',
      'FE!N (feat. Playboi Carti) [Official Audio]'
    );
    assert.equal(cleaned.artist, 'Travis Scott');
    assert.equal(cleaned.title, 'FE!N');

    const collab = cleanLyricsSearchQuery(
      'Kendrick Lamar + SZA',
      'luther (Official Lyric Video)'
    );
    assert.equal(collab.artist, 'Kendrick Lamar');
    assert.equal(collab.title, 'luther');
  });

  it('prefers matching song and artist instead of stale unrelated results', () => {
    const candidates: LrclibCandidate[] = [
      {
        trackName: "God's Plan",
        artistName: 'Drake',
        duration: 198,
        syncedLyrics: "[00:10.00] God's plan",
      },
      {
        trackName: 'Timeless',
        artistName: 'The Weeknd',
        duration: 256,
        syncedLyrics: '[00:12.00] Ever since I was a jit',
      },
    ];

    const best = selectBestLrclibCandidate(candidates, 'The Weeknd + Playboi Carti', 'Timeless', 256);
    assert.ok(best);
    assert.equal(best.trackName, 'Timeless');
    assert.equal(best.artistName, 'The Weeknd');
  });

  it('rejects completely unrelated lyrics candidates', () => {
    const candidates: LrclibCandidate[] = [
      {
        trackName: "God's Plan",
        artistName: 'Drake',
        duration: 198,
        syncedLyrics: "[00:10.00] God's plan",
      },
    ];
    const best = selectBestLrclibCandidate(candidates, 'Daft Punk', 'Around the World', 429);
    assert.equal(best, null);
  });
});
