export interface AudioPreferences { input: string; output: string; noiseSuppression: boolean; sensitivityMode: 'continuous' | 'manual' | 'automatic'; sensitivityDb: number }
const key = 'gaming-ocd.audio.devices';
const defaults: AudioPreferences = { input: '', output: '', noiseSuppression: true, sensitivityMode: 'continuous', sensitivityDb: -45 };

export function readAudioPreferences(): AudioPreferences {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? '{}');
    return {
      input: typeof saved.input === 'string' ? saved.input : defaults.input,
      output: typeof saved.output === 'string' ? saved.output : defaults.output,
      sensitivityMode: ['continuous', 'manual', 'automatic'].includes(saved.sensitivityMode) ? saved.sensitivityMode : defaults.sensitivityMode,
      sensitivityDb: typeof saved.sensitivityDb === 'number' && Number.isFinite(saved.sensitivityDb) ? Math.max(-60, Math.min(-20, saved.sensitivityDb)) : defaults.sensitivityDb,
      noiseSuppression: typeof saved.noiseSuppression === 'boolean' ? saved.noiseSuppression : defaults.noiseSuppression,
    };
  } catch { return { ...defaults }; }
}

export function saveAudioPreferences(value: Partial<AudioPreferences>) {
  try { localStorage.setItem(key, JSON.stringify({ ...readAudioPreferences(), ...value })); } catch { /* Storage may be unavailable. */ }
}
