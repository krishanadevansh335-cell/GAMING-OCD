import { beforeEach, describe, expect, it } from 'vitest';
import { musicControllerAction } from '../src/components/music/musicController';
import { applyMediaAction } from '../src/components/music/SystemMediaControls';
import { useMusicStore } from '../src/stores/useMusicStore';
import type { MusicTrack } from '../src/services/musicService';

const track = (id: string): MusicTrack => ({
  id, provider: 'local', title: id, artist: 'Artist', album: '', duration_ms: 10000,
  format: 'mp3', cover_id: null,
});

describe('system media controls', () => {
  beforeEach(() => useMusicStore.getState().clearQueue());

  it('requires both bumpers for controller shortcuts', () => {
    const buttons = Array<boolean>(16).fill(false);
    buttons[12] = true;
    expect(musicControllerAction(buttons)).toBeNull();
    buttons[4] = true;
    buttons[5] = true;
    expect(musicControllerAction(buttons)).toBe('toggle');
    buttons[12] = false;
    buttons[14] = true;
    expect(musicControllerAction(buttons)).toBe('previous');
    buttons[14] = false;
    buttons[15] = true;
    expect(musicControllerAction(buttons)).toBe('next');
  });

  it('routes transport commands through the existing queue', () => {
    const a = track('a'), b = track('b');
    useMusicStore.getState().playTrack(a, [a, b]);
    applyMediaAction({ action: 'pause' });
    expect(useMusicStore.getState().isPlaying).toBe(false);
    applyMediaAction({ action: 'play' });
    applyMediaAction({ action: 'next' });
    expect(useMusicStore.getState().currentIndex).toBe(1);
    applyMediaAction({ action: 'previous' });
    expect(useMusicStore.getState().currentIndex).toBe(0);
    applyMediaAction({ action: 'unknown' });
    expect(useMusicStore.getState().isPlaying).toBe(true);
  });

  it('ignores commands when there is no active track', () => {
    applyMediaAction({ action: 'play' });
    expect(useMusicStore.getState().isPlaying).toBe(false);
  });
});
