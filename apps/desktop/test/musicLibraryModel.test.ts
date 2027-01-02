import { describe, expect, it } from 'vitest';
import { duplicateMusicCandidates } from '../src/services/musicLibraryModel';
import type { MusicTrack } from '../src/services/musicService';

function track(id: string, title: string, artist: string, duration_ms: number | null): MusicTrack {
  return { id, title, artist, duration_ms, provider: 'local', album: '', format: 'mp3', cover_id: null };
}
describe('music duplicate review', () => {
  it('matches normalized tags and close durations without merging files', () => {
    const result = duplicateMusicCandidates([
      track('a', ' Night  Drive ', 'Artist', 180000),
      track('b', 'night drive', 'ARTIST', 181500),
      track('c', 'night drive', 'Artist', 200000),
      track('d', 'night drive', 'Unknown Artist', 180000),
    ]);
    expect([...result].sort()).toEqual(['local:a', 'local:b']);
  });
  it('does not guess when duration is unavailable', () => {
    expect(duplicateMusicCandidates([track('a', 'Song', 'Artist', null), track('b', 'Song', 'Artist', null)]).size).toBe(0);
  });
});
