export type MixerChannel = { id: string; name: string; volume: number; muted: boolean; active: boolean; master: boolean; peak?: number | null };
export type MixSnapshot = { name: string; master: boolean; volume: number; muted: boolean };
export function snapshotMix(channels: MixerChannel[]): MixSnapshot[] {
  return channels.filter(c => c.master || channels.filter(x => !x.master && x.name === c.name).length === 1)
    .map(({ name, master, volume, muted }) => ({ name, master, volume, muted }));
}
export function matchMix(snapshot: MixSnapshot[], channels: MixerChannel[]) {
  return snapshot.flatMap(saved => {
    const matches = channels.filter(c => saved.master ? c.master : !c.master && c.name === saved.name);
    return matches.length === 1 ? [{ id: matches[0].id, volume: saved.volume, muted: saved.muted }] : [];
  });
}
