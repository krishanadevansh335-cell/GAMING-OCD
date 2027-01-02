import { useEffect, useRef } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useMusicStore } from '../../stores/useMusicStore';
import { musicControllerAction, musicControllerEnabled } from './musicController';
import { preferredGamepad, readDevicePreferences } from '../../services/devicePreferences';

export type MediaAction = { action: string; position?: number | null };

export function applyMediaAction({ action, position }: MediaAction) {
  const state = useMusicStore.getState();
  if (!state.queue[state.currentIndex]) return;
  switch (action) {
    case 'play': state.setPlaying(true); break;
    case 'pause': state.setPlaying(false); break;
    case 'toggle': state.togglePlay(); break;
    case 'stop': state.setPlaying(false); state.seek(0); break;
    case 'next': state.next(); break;
    case 'previous': state.prev(); break;
    case 'seek': if (typeof position === 'number' && Number.isFinite(position)) state.seek(position); break;
  }
}

let systemControlsActive = false;
let systemMediaStatus = 'Waiting for playback';
export function hasSystemMediaControls() { return systemControlsActive; }
export function getSystemMediaStatus() { return systemMediaStatus; }
function setSystemMediaStatus(status: string) {
  if (systemMediaStatus === status) return;
  systemMediaStatus = status;
  window.dispatchEvent(new Event('onyx-system-media-status'));
}

export function SystemMediaControls() {
  const track = useMusicStore(s => s.queue[s.currentIndex]);
  const playing = useMusicStore(s => s.isPlaying);
  const duration = useMusicStore(s => s.duration);
  const cover = useMusicStore(s => s.coverUrl);
  const coverTrackKey = useMusicStore(s => s.coverTrackKey);
  const sequence = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<MediaAction>('onyx-system-media-command', event => applyMediaAction(event.payload))
      .then(fn => { if (disposed) fn(); else unlisten = fn; }).catch(() => {});
    return () => { disposed = true; unlisten?.(); };
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    let previous: string | null = null;
    const stop = () => { window.clearInterval(timer); timer = undefined; previous = null; };
    const configure = () => {
      stop();
      if (!musicControllerEnabled()) return;
      const preferences = readDevicePreferences();
      timer = window.setInterval(() => {
        if (!document.hasFocus()) { previous = null; return; }
        try {
          const pad = preferredGamepad(Array.from(navigator.getGamepads?.() ?? []), preferences.preferredPad);
          const action = pad ? musicControllerAction(pad.buttons.map(button => button.pressed)) : null;
          if (action && action !== previous) applyMediaAction({ action });
          previous = action;
        } catch { previous = null; }
      }, 125);
    };
    configure();
    window.addEventListener('onyx-music-preferences', configure);
    return () => { stop(); window.removeEventListener('onyx-music-preferences', configure); };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    const key = track ? `${track.provider}:${track.id}` : null;
    const publish = (includeArtwork: boolean) => {
      const state = useMusicStore.getState();
      const current = state.queue[state.currentIndex];
      const currentKey = current ? `${current.provider}:${current.id}` : null;
      if (currentKey !== key) return;
      const snapshot = current ? {
        trackId: currentKey, title: current.title, artist: current.artist, album: current.album,
        duration: state.duration, position: state.currentTime, playing: state.isPlaying,
        artwork: includeArtwork && state.coverTrackKey === currentKey ? state.coverUrl : null,
      } : null;
      sequence.current = sequence.current.then(() => invoke('music_system_update', { snapshot }))
        .then(() => {
          systemControlsActive = Boolean(snapshot);
          setSystemMediaStatus(snapshot ? 'Connected to system media controls' : 'Waiting for playback');
        })
        .catch(error => {
          systemControlsActive = false;
          setSystemMediaStatus(`System media controls unavailable: ${String(error)}`);
        });
    };
    publish(true);
    const timer = window.setInterval(() => publish(false), 5000);
    return () => window.clearInterval(timer);
  }, [track?.id, track?.provider, track?.title, track?.artist, track?.album, playing, duration, cover, coverTrackKey]);
  useEffect(() => () => {
    if (isTauri()) void sequence.current.then(() => invoke('music_system_update', { snapshot: null })).catch(() => {});
    systemControlsActive = false;
  }, []);
  return null;
}
