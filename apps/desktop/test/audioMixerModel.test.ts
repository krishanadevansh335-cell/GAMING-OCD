import { describe, expect, it } from 'vitest';
import { matchMix, snapshotMix, type MixerChannel } from '../src/services/audioMixerModel';

const channel = (id: string, name: string, master = false): MixerChannel =>
  ({ id, name, master, active: true, volume: .5, muted: false });
describe('audio mixer snapshots', () => {
  it('matches current session IDs by unique name and restores master', () => {
    const saved = snapshotMix([channel('master', 'Output', true), channel('old', 'Game')]);
    expect(matchMix(saved, [channel('master', 'Output', true), channel('new', 'Game')]))
      .toEqual([{ id: 'master', volume: .5, muted: false }, { id: 'new', volume: .5, muted: false }]);
  });
  it('skips ambiguous and missing sessions', () => {
    const saved = snapshotMix([channel('a', 'Game'), channel('b', 'Game'), channel('c', 'Music')]);
    expect(saved.map(c => c.name)).toEqual(['Music']);
    expect(matchMix(saved, [channel('x', 'Music'), channel('y', 'Music')])).toEqual([]);
    expect(matchMix(saved, [])).toEqual([]);
  });
});
