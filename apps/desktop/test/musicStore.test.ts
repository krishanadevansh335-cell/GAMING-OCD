import { describe, expect, it, beforeEach } from 'vitest';
import { useMusicStore } from '../src/stores/useMusicStore';
import type { MusicTrack } from '../src/services/musicService';

const track = (id: string, title = `Track ${id}`): MusicTrack => ({
  id,
  provider: 'local',
  title,
  artist: 'Artist',
  album: 'Album',
  duration_ms: 180_000,
  format: 'flac',
  cover_id: null,
});

describe('useMusicStore', () => {
  beforeEach(() => {
    useMusicStore.getState().clearQueue();
    useMusicStore.setState({ repeat: 'off', shuffle: false, volume: 0.8 });
  });

  it('plays a track within a context queue and advances with next/prev', () => {
    const a = track('1');
    const b = track('2');
    const store = useMusicStore.getState();
    store.playTrack(a, [a, b]);
    expect(useMusicStore.getState().currentIndex).toBe(0);
    expect(useMusicStore.getState().isPlaying).toBe(true);

    store.next();
    expect(useMusicStore.getState().currentIndex).toBe(1);
    store.next();
    // repeat === 'off' stops at the end
    expect(useMusicStore.getState().isPlaying).toBe(false);

    store.prev();
    expect(useMusicStore.getState().currentIndex).toBe(0);
  });

  it('loops queue when repeat is set to all and restarts current track on one', () => {
    const a = track('1');
    const b = track('2');
    const store = useMusicStore.getState();
    store.playTrack(b, [a, b]);
    store.cycleRepeat(); // all
    store.next();
    expect(useMusicStore.getState().currentIndex).toBe(0);
    store.cycleRepeat(); // one
    store.setTime(42);
    store.next();
    expect(useMusicStore.getState().currentIndex).toBe(0);
    expect(useMusicStore.getState().currentTime).toBe(0);
  });

  it('removes items safely and clears playing state when empty', () => {
    const a = track('1');
    const b = track('2');
    const store = useMusicStore.getState();
    store.playTrack(b, [a, b]);
    store.removeFromQueue(0);
    expect(useMusicStore.getState().currentIndex).toBe(0);
    store.removeFromQueue(0);
    expect(useMusicStore.getState().currentIndex).toBe(-1);
    expect(useMusicStore.getState().isPlaying).toBe(false);
  });

  it('reorders the queue without changing the playing track', () => {
    const a = track('1'), b = track('2'), c = track('3');
    const store = useMusicStore.getState();
    store.playTrack(b, [a, b, c]);
    store.moveQueueItem(0, 2);
    expect(useMusicStore.getState().queue.map(t => t.id)).toEqual(['2', '3', '1']);
    expect(useMusicStore.getState().currentIndex).toBe(0);
    store.moveQueueItem(0, 2);
    expect(useMusicStore.getState().queue[useMusicStore.getState().currentIndex].id).toBe('2');
  });
});
