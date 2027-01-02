import { useEffect, useRef } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { musicService, type MusicTrack } from '../../services/musicService';
import { useGameStore } from '../../stores/useGameStore';
import { useMusicStore } from '../../stores/useMusicStore';

export type GameMusicRules = Record<string, { playlistId: number; volume: number }>;
export function readGameMusicRules(): GameMusicRules {
  try { return JSON.parse(localStorage.getItem('onyx.music.game-rules') ?? '{}') as GameMusicRules; }
  catch { return {}; }
}
export function saveGameMusicRules(rules: GameMusicRules) {
  try { localStorage.setItem('onyx.music.game-rules', JSON.stringify(rules)); } catch { /* Storage unavailable */ }
}

/** Optional playlist switching follows verified launcher sessions. */
export function GameMusicAutomation() {
  const session = useGameStore(state => state.activeSession);
  const runningId = session?.status === 'running' ? session.game_id : null;
  const saved = useRef<{ queue: MusicTrack[]; currentIndex: number; isPlaying: boolean; currentTime: number; duration: number; volume: number } | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    if (!isTauri()) return;
    // Wait through launch handoff states before restoring the previous session.
    if (session?.status === 'requested' || session?.status === 'client_handoff') return;
    const token = ++generation.current;
    if (!runningId) {
      if (saved.current) {
        useMusicStore.setState(saved.current);
        saved.current = null;
      }
      return;
    }
    const rule = readGameMusicRules()[runningId];
    if (!rule || !Number.isFinite(rule.volume)) return;
    void musicService.listPlaylists().then(playlists => {
      if (generation.current !== token) return;
      const playlist = playlists.find(p => p.id === rule.playlistId);
      const tracks: MusicTrack[] = (playlist?.items ?? []).map(item => ({
        id: item.track_id, provider: item.provider, title: item.title, artist: item.artist,
        album: item.album, duration_ms: item.duration_ms, format: 'audio', cover_id: null,
      }));
      if (!tracks.length) return;
      const state = useMusicStore.getState();
      saved.current ??= { queue: state.queue, currentIndex: state.currentIndex, isPlaying: state.isPlaying,
        currentTime: state.currentTime, duration: state.duration, volume: state.volume };
      state.setVolume(rule.volume);
      state.playTrack(tracks[0], tracks);
    }).catch(() => {});
    return () => { generation.current++; };
  }, [runningId, session?.status]);
  return null;
}
