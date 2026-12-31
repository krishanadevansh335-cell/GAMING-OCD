import { useEffect, useRef } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { musicService } from '../../services/musicService';
import { readAudioPreferences } from '../../services/audioPreferences';
import { useMusicStore } from '../../stores/useMusicStore';

type OutputAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

/** The single playback element stays mounted when navigating between pages. */
export function MusicPlayback() {
  const audio = useRef<OutputAudio | null>(null);
  const track = useMusicStore(s => s.queue[s.currentIndex]);
  const playing = useMusicStore(s => s.isPlaying);
  const volume = useMusicStore(s => s.volume);

  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    let cancelled = false;
    el.pause();
    el.removeAttribute('src');
    const store = useMusicStore.getState();
    store.setCoverUrl(null);
    store.setCoverLoading(Boolean(isTauri() && track?.cover_id && track.provider === 'navidrome'));
    store.setDuration(0);
    if (!track || !isTauri()) return;
    void (async () => {
      try {
        const url = await musicService.getStreamUrl(track.provider, track.id);
        if (cancelled) return;
        const output = readAudioPreferences().output;
        if (output && output !== 'default' && el.setSinkId) await el.setSinkId(output).catch(() => {});
        if (cancelled) return;
        el.src = url;
        el.volume = useMusicStore.getState().volume;
        if (useMusicStore.getState().isPlaying) await el.play();
        if (track.cover_id && track.provider === 'navidrome') {
          const cover = await musicService.getCoverUrl(track.provider, track.cover_id).catch(() => null);
          if (!cancelled) useMusicStore.getState().setCoverUrl(cover);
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

  return <audio ref={audio} preload="metadata"
    onTimeUpdate={event => useMusicStore.getState().setTime(event.currentTarget.currentTime)}
    onLoadedMetadata={event => useMusicStore.getState().setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
    onEnded={event => {
      const store = useMusicStore.getState();
      const previous = store.currentIndex;
      store.next();
      if (useMusicStore.getState().currentIndex === previous && useMusicStore.getState().isPlaying) {
        event.currentTarget.currentTime = 0;
        void event.currentTarget.play().catch(() => useMusicStore.getState().setPlaying(false));
      }
    }}
    onError={() => { useMusicStore.getState().setError('Audio stream could not be decoded or reached.'); useMusicStore.getState().setPlaying(false); }} />;
}
