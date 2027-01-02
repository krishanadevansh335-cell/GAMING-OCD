import { useEffect, useRef } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { musicService } from '../../services/musicService';
import { readAudioPreferences } from '../../services/audioPreferences';
import { useMusicStore } from '../../stores/useMusicStore';

type OutputAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

// Serialize native commands so rapid track changes cannot leave an old track playing.
let nativeCommands: Promise<unknown> = Promise.resolve();
function nativeCommand(command: string, args: Record<string, unknown>) {
  const result = nativeCommands.then(() => invoke<void>(command, args));
  nativeCommands = result.catch(() => {});
  return result;
}
function control(action: string, value?: number) {
  return nativeCommand('music_native_control', { action, value });
}
function musicOutput() {
  try { return localStorage.getItem('onyx.music.output') || null; } catch { return null; }
}
type NativeProgress = { track_id: string; position: number; duration: number | null; playing: boolean; ended: boolean };

function NativeMusicPlayback() {
  const track = useMusicStore(s => s.queue[s.currentIndex]);
  const playing = useMusicStore(s => s.isPlaying);
  const volume = useMusicStore(s => s.muted ? 0 : s.volume * (s.ducked ? 0.25 : 1));
  const id = track?.provider === 'local' ? track.id : null;
  useEffect(() => {
    if (!isTauri() || !id) return;
    let cancelled = false;
    const state = useMusicStore.getState();
    const resumePosition = state.currentTime;
    state.setCoverUrl(null);
    state.setCoverLoading(true);
    void invoke<string | null>('music_local_artwork', { trackId: id }).then(url => {
      if (!cancelled) useMusicStore.getState().setCoverUrl(url, `local:${id}`);
    }).catch(() => {}).finally(() => {
      if (!cancelled) useMusicStore.getState().setCoverLoading(false);
    });
    void nativeCommand('music_native_play', { trackId: id, volume: state.muted ? 0 : state.volume * (state.ducked ? 0.25 : 1), output: musicOutput() })
      .then(async () => {
        if (cancelled) return;
        if (resumePosition > 0) await control('seek', resumePosition).catch(() => {});
        if (!useMusicStore.getState().isPlaying) return control('pause');
        if (track) void musicService.recordActivity(track, true).catch(() => {});
      })
      .catch(error => {
        if (!cancelled) {
          useMusicStore.getState().setError(`Playback failed: ${String(error)}`);
          useMusicStore.getState().setPlaying(false);
        }
      });
    return () => { cancelled = true; void control('stop').catch(() => {}); };
  }, [id]);
  useEffect(() => {
    if (isTauri() && id) void control(playing ? 'resume' : 'pause').catch(() => {});
  }, [id, playing]);
  useEffect(() => {
    if (isTauri() && id) void control('volume', volume).catch(() => {});
  }, [id, volume]);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<NativeProgress>('onyx-music-progress', ({ payload }) => {
      const state = useMusicStore.getState();
      const current = state.queue[state.currentIndex];
      if (current?.provider !== 'local' || current.id !== payload.track_id) return;
      state.setTime(payload.position);
      state.setDuration(payload.duration ?? 0);
      if (payload.ended) {
        const previous = state.currentIndex;
        state.next();
        if (useMusicStore.getState().currentIndex === previous && useMusicStore.getState().isPlaying) {
          void nativeCommand('music_native_play', { trackId: current.id, volume: state.muted ? 0 : state.volume * (state.ducked ? 0.25 : 1), output: musicOutput() }).catch(error => {
            state.setError(String(error)); state.setPlaying(false);
          });
        }
      }
    }).then(fn => { if (disposed) fn(); else unlisten = fn; });
    return () => { disposed = true; unlisten?.(); };
  }, []);
  useEffect(() => {
    function seek(event: Event) {
      if (id && isTauri()) void control('seek', (event as CustomEvent<number>).detail).catch(error =>
        useMusicStore.getState().setError(`Seek failed: ${String(error)}`));
    }
    window.addEventListener('gcc-music-seek', seek);
    return () => window.removeEventListener('gcc-music-seek', seek);
  }, [id]);
  return null;
}

/** The single playback element stays mounted when navigating between pages. */
export function MusicPlayback() {
  const audio = useRef<OutputAudio | null>(null);
  const recorded = useRef<string | null>(null);
  const track = useMusicStore(s => s.queue[s.currentIndex]);
  const playing = useMusicStore(s => s.isPlaying);
  const volume = useMusicStore(s => s.muted ? 0 : s.volume * (s.ducked ? 0.25 : 1));

  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    let cancelled = false;
    recorded.current = null;
    el.pause();
    el.removeAttribute('src');
    const store = useMusicStore.getState();
    store.setCoverUrl(null);
    store.setCoverLoading(Boolean(isTauri() && track?.cover_id && track.provider === 'navidrome'));
    store.setDuration(0);
    if (!track || track.provider === 'local' || !isTauri()) return;
    void (async () => {
      try {
        const directStream = Boolean(track.stream_url && track.stream_url.startsWith('https://'));
        const url = directStream
          ? track.stream_url!
          : await musicService.getStreamUrl(track.provider, track.id);
        if (cancelled) return;
        const output = readAudioPreferences().output;
        if (output && output !== 'default' && el.setSinkId) await el.setSinkId(output).catch(() => {});
        if (cancelled) return;
        el.src = url;
        const state = useMusicStore.getState();
        el.volume = state.muted ? 0 : state.volume * (state.ducked ? 0.25 : 1);
        if (track.artwork_url && track.artwork_url.startsWith('https://')) {
          useMusicStore.getState().setCoverUrl(track.artwork_url, `${track.provider}:${track.id}`);
        }
        if (useMusicStore.getState().isPlaying) await el.play();
        if (track.cover_id && track.provider === 'navidrome') {
          const cover = await musicService.getCoverUrl(track.provider, track.cover_id).catch(() => null);
          if (!cancelled) useMusicStore.getState().setCoverUrl(cover, `${track.provider}:${track.id}`);
        }
      } catch (error) {
        if (!cancelled) {
          useMusicStore.getState().setError(`Playback failed: ${String(error)}`);
          useMusicStore.getState().setPlaying(false);
        }
      } finally {
        if (!cancelled) useMusicStore.getState().setCoverLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [track?.id, track?.provider]);

  useEffect(() => {
    const el = audio.current;
    if (!el?.getAttribute('src')) return;
    if (playing) void el.play().catch(error => {
      useMusicStore.getState().setError(`Playback failed: ${String(error)}`);
      useMusicStore.getState().setPlaying(false);
    });
    else el.pause();
  }, [playing]);

  useEffect(() => { if (audio.current) audio.current.volume = volume; }, [volume]);
  useEffect(() => {
    function seek(event: Event) {
      const el = audio.current;
      if (el?.getAttribute('src')) el.currentTime = (event as CustomEvent<number>).detail;
    }
    window.addEventListener('gcc-music-seek', seek);
    return () => window.removeEventListener('gcc-music-seek', seek);
  }, []);

  return <><NativeMusicPlayback /><audio ref={audio} preload="metadata"
    onPlaying={() => {
      const current = useMusicStore.getState();
      const song = current.queue[current.currentIndex];
      if (!song || song.provider === 'local') return;
      const key = `${song.provider}:${song.id}`;
      if (recorded.current !== key) {
        recorded.current = key;
        void musicService.recordActivity(song, true).catch(() => {});
      }
    }}
    onTimeUpdate={event => useMusicStore.getState().setTime(event.currentTarget.currentTime)}
    onLoadedMetadata={event => {
      const state = useMusicStore.getState();
      const resumePosition = state.currentTime;
      state.setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0);
      if (resumePosition > 0 && resumePosition < event.currentTarget.duration) event.currentTarget.currentTime = resumePosition;
    }}
    onEnded={event => {
      const store = useMusicStore.getState();
      const previous = store.currentIndex;
      store.next();
      if (useMusicStore.getState().currentIndex === previous && useMusicStore.getState().isPlaying) {
        event.currentTarget.currentTime = 0;
        void event.currentTarget.play().catch(() => useMusicStore.getState().setPlaying(false));
      }
    }}
    onError={() => { useMusicStore.getState().setError('Audio stream could not be decoded or reached.'); useMusicStore.getState().setPlaying(false); }} /></>;
}
