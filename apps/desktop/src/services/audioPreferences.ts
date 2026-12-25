export interface AudioPreferences { input: string; output: string; noiseSuppression: boolean }
const key = 'gaming-ocd.audio.devices';
const defaults: AudioPreferences = { input: '', output: '', noiseSuppression: true };

export function readAudioPreferences(): AudioPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    return {
      input: typeof saved.input === 'string' ? saved.input : defaults.input,
      output: typeof saved.output === 'string' ? saved.output : defaults.output,
      noiseSuppression: typeof saved.noiseSuppression === 'boolean' ? saved.noiseSuppression : defaults.noiseSuppression,
    };
  } catch { return { ...defaults }; }
}

export function saveAudioPreferences(value: Partial<AudioPreferences>) {
  try { localStorage.setItem(key, JSON.stringify({ ...readAudioPreferences(), ...value })); } catch { /* Storage may be unavailable. */ }
}
