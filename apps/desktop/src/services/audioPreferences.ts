export interface AudioPreferences { input: string; output: string }
const key = 'gaming-ocd.audio.devices';

export function readAudioPreferences(): AudioPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    return { input: typeof saved.input === 'string' ? saved.input : '', output: typeof saved.output === 'string' ? saved.output : '' };
  } catch { return { input: '', output: '' }; }
}

export function saveAudioPreferences(value: AudioPreferences) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be unavailable. */ }
}
