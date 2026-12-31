import { useEffect, useRef, useState } from 'react';
import { communicationService } from '../../services/communicationService';
import { readAudioPreferences } from '../../services/audioPreferences';
import { soundboardService } from './soundboardService';

interface Preferences { volume: number; muted: boolean }
const key = 'gaming-ocd.soundboard.preferences';
function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '{}');
    return { volume: typeof value.volume === 'number' ? Math.max(0, Math.min(1, value.volume)) : 0.7, muted: value.muted === true };
  } catch { return { volume: 0.7, muted: false }; }
}
type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

export function useSoundboardPlayback(room: string | undefined, deafened: boolean) {
  const [preferences, setPreferences] = useState(readPreferences);
  const [emojis, setEmojis] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const settings = useRef({ ...preferences, deafened });
  const playing = useRef(new Set<HTMLAudioElement>());
  useEffect(() => {
    settings.current = { ...preferences, deafened };
    try { localStorage.setItem(key, JSON.stringify(preferences)); } catch { /* unavailable */ }
    for (const audio of playing.current) {
      audio.volume = preferences.volume;
      if (preferences.muted || deafened) audio.pause();
    }
  }, [preferences, deafened]);
  useEffect(() => {
    if (!room) return;
    let alive = true;
    let unlisten: (() => void) | undefined;
    const cache = new Map<string, string>();
    const timers = new Map<string, number>();
    const seen = new Set<string>();
    const audioUrl = async (id: string) => {
      const cached = cache.get(id);
      if (cached) { cache.delete(id); cache.set(id, cached); return cached; }
      const { mime, data } = await soundboardService.audio(room, id);
      if (!alive) return undefined;
      const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      if (cache.has(id)) URL.revokeObjectURL(cache.get(id)!);
      cache.set(id, url);
      while (cache.size > 20) {
        const oldest = cache.keys().next().value!;
        URL.revokeObjectURL(cache.get(oldest)!); cache.delete(oldest);
      }
      return url;
    };
    void communicationService.onEvent(event => {
      if (!alive || event.type !== 'soundboard' || event.room_id !== room ||
        typeof event.sound_id !== 'string' || typeof event.sender_id !== 'string' ||
        typeof event.event_id !== 'string' || typeof event.emoji !== 'string' ||
        typeof event.duration_ms !== 'number' || seen.has(event.event_id)) return;
      seen.add(event.event_id);
      if (seen.size > 200) seen.delete(seen.values().next().value!);
      const sender = event.sender_id;
      const emoji = event.emoji;
      setEmojis(current => ({ ...current, [sender]: emoji }));
      window.clearTimeout(timers.get(sender));
      timers.set(sender, window.setTimeout(() => {
        setEmojis(current => { const next = { ...current }; delete next[sender]; return next; });
        timers.delete(sender);
      }, Math.max(1, Math.min(10000, event.duration_ms))));
      if (settings.current.muted || settings.current.deafened) return;
      void (async () => {
        try {
          const url = await audioUrl(event.sound_id as string);
          if (!alive || !url || settings.current.muted || settings.current.deafened) return;
          const audio = new Audio(url) as SinkAudio;
          audio.volume = settings.current.volume;
          const output = readAudioPreferences().output;
          if (output && audio.setSinkId) await audio.setSinkId(output).catch(() => {});
          if (!alive || settings.current.muted || settings.current.deafened) return;
          playing.current.add(audio);
          const done = () => playing.current.delete(audio);
          audio.onended = done; audio.onerror = done; audio.onpause = done;
          await audio.play().catch(() => { done(); if (alive) setError('Soundboard playback could not start.'); });
        } catch { if (alive) setError('Could not load the soundboard audio.'); }
      })();
    }).then(fn => { if (alive) unlisten = fn; else fn(); }).catch(() => { if (alive) setError('Soundboard events are unavailable.'); });
    return () => {
      alive = false; unlisten?.();
      for (const timer of timers.values()) window.clearTimeout(timer);
      for (const url of cache.values()) URL.revokeObjectURL(url);
      for (const audio of playing.current) { audio.pause(); audio.removeAttribute('src'); }
      playing.current.clear();
      setEmojis({}); setError('');
    };
  }, [room]);
  return { preferences, setPreferences, emojis, error, clearError: () => setError('') };
}
