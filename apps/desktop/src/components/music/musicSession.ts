import type { MusicTrack } from '../../services/musicService';

const KEY = 'onyx.music.last-session';
export interface SavedMusicSession {
  queue: MusicTrack[];
  currentIndex: number;
  currentTime: number;
  volume: number;
}

export function readMusicSession(): SavedMusicSession | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedMusicSession | null;
    if (!value || !Array.isArray(value.queue) || value.queue.length > 500 ||
      !value.queue.every(t => t && typeof t.id === 'string' && typeof t.title === 'string' &&
        typeof t.artist === 'string' && (t.provider === 'local' || t.provider === 'navidrome')) ||
      !Number.isInteger(value.currentIndex) || value.currentIndex < 0 || value.currentIndex >= value.queue.length ||
      !Number.isFinite(value.currentTime) || !Number.isFinite(value.volume)) return null;
    return { ...value, currentTime: Math.max(0, value.currentTime), volume: Math.min(1, Math.max(0, value.volume)) };
  } catch { return null; }
}

export function saveMusicSession(session: SavedMusicSession | null) {
  try {
    if (!session || session.queue.length > 500) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(session));
  } catch { /* Storage can be unavailable or full. */ }
}

const GAMING_KEY = 'onyx.music.gaming-performance';
export function gamingMusicModeEnabled() {
  try { return localStorage.getItem(GAMING_KEY) !== 'off'; } catch { return true; }
}
export function setGamingMusicMode(enabled: boolean) {
  try { localStorage.setItem(GAMING_KEY, enabled ? 'on' : 'off'); } catch { /* Storage unavailable. */ }
  window.dispatchEvent(new Event('onyx-music-preferences'));
}
export function voiceDuckingEnabled() {
  try { return localStorage.getItem('onyx.music.voice-ducking') === 'on'; } catch { return false; }
}
export function setVoiceDucking(enabled: boolean) {
  try { localStorage.setItem('onyx.music.voice-ducking', enabled ? 'on' : 'off'); } catch { /* Storage unavailable. */ }
  window.dispatchEvent(new Event('onyx-music-preferences'));
}
