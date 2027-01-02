import type { MusicTrack } from './musicService';

/** Identify candidates for review. Never delete or merge files automatically. */
export function duplicateMusicCandidates(tracks: MusicTrack[]): Set<string> {
  const groups = new Map<string, MusicTrack[]>();
  for (const track of tracks) {
    const normalize = (s: string) => s.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
    const title = normalize(track.title);
    const artist = normalize(track.artist);
    if (!title || !artist || artist === 'unknown artist') continue;
    const key = JSON.stringify([track.provider, title, artist]);
    const group = groups.get(key) ?? [];
    group.push(track);
    groups.set(key, group);
  }
  const result = new Set<string>();
  for (const group of groups.values()) {
    const timed = group.filter(t => t.duration_ms != null && t.duration_ms > 0)
      .sort((a, b) => a.duration_ms! - b.duration_ms!);
    for (let i = 1; i < timed.length; i++) {
      if (timed[i].duration_ms! - timed[i - 1].duration_ms! <= 2000) {
        result.add(`${timed[i - 1].provider}:${timed[i - 1].id}`);
        result.add(`${timed[i].provider}:${timed[i].id}`);
      }
    }
  }
  return result;
}
