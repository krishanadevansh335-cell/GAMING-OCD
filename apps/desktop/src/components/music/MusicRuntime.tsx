import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useVoiceControllerContext } from '../../features/voice/VoiceProvider';
import { useGameStore } from '../../stores/useGameStore';
import { useMusicStore } from '../../stores/useMusicStore';
import { gamingMusicModeEnabled, voiceDuckingEnabled, saveMusicSession } from './musicSession';
import { hasSystemMediaControls } from './SystemMediaControls';

/** Keeps optional music behavior independent of the page currently displayed. */
export function MusicRuntime() {
  const { voice } = useVoiceControllerContext();
  const running = useGameStore(s => s.activeSession?.status === 'running');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const changed = () => setRevision(n => n + 1);
    window.addEventListener('onyx-music-preferences', changed);
    return () => window.removeEventListener('onyx-music-preferences', changed);
  }, []);
  useEffect(() => {
    const enabled = running && gamingMusicModeEnabled();
    if (enabled) document.documentElement.dataset.musicGaming = 'true';
    else delete document.documentElement.dataset.musicGaming;
    if (isTauri()) void invoke('music_native_control', { action: 'gaming_mode', value: enabled ? 1 : 0 }).catch(() => {});
    return () => { delete document.documentElement.dataset.musicGaming; };
  }, [running, revision]);
  useEffect(() => {
    useMusicStore.getState().setDucked(voice.status === 'connected' && voiceDuckingEnabled());
    return () => useMusicStore.getState().setDucked(false);
  }, [voice.status, revision]);
  useEffect(() => {
    let timer: number | undefined;
    const save = () => {
      const s = useMusicStore.getState();
      saveMusicSession(s.queue.length && s.currentIndex >= 0
        ? { queue: s.queue, currentIndex: s.currentIndex, currentTime: s.currentTime, volume: s.volume }
        : null);
    };
    const unsubscribe = useMusicStore.subscribe((s, prev) => {
      if (s.queue === prev.queue && s.currentIndex === prev.currentIndex &&
        s.currentTime === prev.currentTime && s.volume === prev.volume) return;
      if (timer === undefined) timer = window.setTimeout(() => { timer = undefined; save(); }, 5000);
    });
    const beforeUnload = () => { if (timer !== undefined) save(); };
    window.addEventListener('beforeunload', beforeUnload);
    return () => { unsubscribe(); window.removeEventListener('beforeunload', beforeUnload); window.clearTimeout(timer); };
  }, []);
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      const s = useMusicStore.getState();
      if (!s.queue.length || event.repeat || hasSystemMediaControls()) return;
      switch (event.key) {
        case 'MediaPlayPause': s.togglePlay(); break;
        case 'MediaTrackNext': s.next(); break;
        case 'MediaTrackPrevious': s.prev(); break;
        case 'MediaStop': s.setPlaying(false); s.seek(0); break;
        default: return;
      }
      event.preventDefault();
    };
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  }, []);
  return null;
}
