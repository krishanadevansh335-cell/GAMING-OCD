import { create } from 'zustand';
import type { MusicTrack } from '../services/musicService';

export type RepeatMode = 'off' | 'all' | 'one';

interface MusicState {
  queue: MusicTrack[];
  currentIndex: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  toggleMute: () => void;
  ducked: boolean;
  setDucked: (ducked: boolean) => void;
  shuffle: boolean;
  repeat: RepeatMode;
  error: string | null;
  coverUrl: string | null;
  coverTrackKey: string | null;
  coverLoading: boolean;
  setCoverLoading: (loading: boolean) => void;
  setCoverUrl: (url: string | null, trackKey?: string) => void;
  seek: (seconds: number) => void;
  playTrack: (track: MusicTrack, contextQueue?: MusicTrack[]) => void;
  addToQueue: (track: MusicTrack) => void;
  removeFromQueue: (index: number) => void;
  moveQueueItem: (from: number, to: number) => void;
  clearQueue: () => void;
  togglePlay: () => void;
  setPlaying: (playing: boolean) => void;
  next: () => void;
  prev: () => void;
  setTime: (seconds: number) => void;
  setDuration: (seconds: number) => void;
  setVolume: (volume: number) => void;
  toggleShuffle: () => void;
  cycleRepeat: () => void;
  setError: (error: string | null) => void;
}

export const useMusicStore = create<MusicState>((set, get) => ({
  queue: [],
  currentIndex: -1,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: 0.8,
  muted: false,
  toggleMute: () => set(s => ({ muted: !s.muted })),
  ducked: false,
  setDucked: (ducked) => set({ ducked }),
  shuffle: false,
  repeat: 'off',
  error: null,
  coverUrl: null,
  coverTrackKey: null,
  coverLoading: false,
  setCoverLoading: (coverLoading) => set({ coverLoading }),
  setCoverUrl: (coverUrl, trackKey) => set({ coverUrl, coverTrackKey: coverUrl ? trackKey ?? null : null }),
  seek: (seconds) => {
    const duration = get().duration;
    const time = Math.max(0, Math.min(duration || 0, seconds));
    set({ currentTime: time });
    window.dispatchEvent(new CustomEvent('gcc-music-seek', { detail: time }));
  },

  playTrack: (track, contextQueue) => {
    const queue = contextQueue && contextQueue.length > 0 ? contextQueue : [track];
    const found = queue.findIndex((t) => t.id === track.id && t.provider === track.provider);
    if (found >= 0) {
      set({ queue, currentIndex: found, isPlaying: true, currentTime: 0, error: null });
    } else {
      set({
        queue: [...queue, track],
        currentIndex: queue.length,
        isPlaying: true,
        currentTime: 0,
        error: null,
      });
    }
  },

  addToQueue: (track) => {
    const { queue, currentIndex } = get();
    const nextQueue = [...queue, track];
    set({ queue: nextQueue, currentIndex: currentIndex < 0 ? 0 : currentIndex });
  },

  removeFromQueue: (index) => {
    const { queue, currentIndex } = get();
    if (index < 0 || index >= queue.length) return;
    const nextQueue = queue.filter((_, i) => i !== index);
    if (nextQueue.length === 0) {
      set({ queue: [], currentIndex: -1, isPlaying: false, currentTime: 0, duration: 0 });
      return;
    }
    let nextIndex = currentIndex;
    if (index < currentIndex) nextIndex -= 1;
    else if (index === currentIndex) nextIndex = Math.min(currentIndex, nextQueue.length - 1);
    set({ queue: nextQueue, currentIndex: nextIndex });
  },

  moveQueueItem: (from, to) => {
    const { queue, currentIndex } = get();
    if (from < 0 || to < 0 || from >= queue.length || to >= queue.length || from === to) return;
    const reordered = [...queue];
    const [item] = reordered.splice(from, 1);
    reordered.splice(to, 0, item);
    const index = currentIndex === from ? to
      : from < currentIndex && to >= currentIndex ? currentIndex - 1
      : from > currentIndex && to <= currentIndex ? currentIndex + 1 : currentIndex;
    set({ queue: reordered, currentIndex: index });
  },

  clearQueue: () =>
    set({ queue: [], currentIndex: -1, isPlaying: false, currentTime: 0, duration: 0, error: null }),

  togglePlay: () => {
    const { queue, currentIndex, isPlaying } = get();
    if (queue.length === 0 || currentIndex < 0) return;
    set({ isPlaying: !isPlaying, error: null });
  },

  setPlaying: (isPlaying) => set({ isPlaying }),

  next: () => {
    const { queue, currentIndex, shuffle, repeat } = get();
    if (queue.length === 0) return;
    if (repeat === 'one') {
      set({ currentTime: 0, isPlaying: true });
      return;
    }
    if (shuffle && queue.length > 1) {
      const offset = 1 + Math.floor(Math.random() * (queue.length - 1));
      const pick = (currentIndex + offset) % queue.length;
      set({ currentIndex: pick, currentTime: 0, isPlaying: true, error: null });
      return;
    }
    if (currentIndex + 1 < queue.length) {
      set({ currentIndex: currentIndex + 1, currentTime: 0, isPlaying: true, error: null });
    } else if (repeat === 'all') {
      set({ currentIndex: 0, currentTime: 0, isPlaying: true, error: null });
    } else {
      set({ isPlaying: false, currentTime: 0 });
    }
  },

  prev: () => {
    const { queue, currentIndex, currentTime } = get();
    if (queue.length === 0) return;
    if (currentTime > 3) {
      get().seek(0);
      return;
    }
    const prevIdx = currentIndex > 0 ? currentIndex - 1 : queue.length - 1;
    set({ currentIndex: prevIdx, currentTime: 0, isPlaying: true, error: null });
  },

  setTime: (currentTime) => set({ currentTime: Math.max(0, currentTime) }),
  setDuration: (duration) => set({ duration: Math.max(0, duration) }),
  setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)) }),
  toggleShuffle: () => set((s) => ({ shuffle: !s.shuffle })),
  cycleRepeat: () =>
    set((s) => ({ repeat: s.repeat === 'off' ? 'all' : s.repeat === 'all' ? 'one' : 'off' })),
  setError: (error) => set({ error }),
}));
