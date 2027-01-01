export const actionLabels = {
  empty: 'Empty',
  record: 'Toggle OBS recording',
  stream: 'Toggle OBS streaming',
  scene: 'Switch OBS scene',
  launch: 'Launch game',
  application: 'Launch application',
  mic: 'Toggle voice microphone',
  deafen: 'Toggle voice deafen',
  music: 'Play / pause music',
  next: 'Next track',
  previous: 'Previous track',
  navigate: 'Open page',
} as const;
export type DeckAction = keyof typeof actionLabels;
export const iconChoices = ['auto', 'gamepad', 'audio', 'radio', 'music', 'scene', 'record', 'grid'] as const;
export type DeckIcon = typeof iconChoices[number];
export type DeckKey = { action: DeckAction; value: string; label: string; color: string; icon?: DeckIcon };
export type DeckProfile = { id: string; name: string; gameId?: string; keys: DeckKey[] };
export type DeckData = { version: 1; active: string; profiles: DeckProfile[] };
export const deckColors = ['#e85360', '#e49a52', '#5d9ddc', '#a07ce5', '#53aa8a', '#8795a8'];
export const emptyKey = (): DeckKey => ({ action: 'empty', value: '', label: '', color: deckColors[0] });
export function newProfile(name: string): DeckProfile {
  return { id: crypto.randomUUID(), name, keys: Array.from({ length: 12 }, emptyKey) };
}
export function initialDeck(): DeckData {
  const profile = newProfile('Desktop');
  const defaults: DeckAction[] = ['record', 'stream', 'mic', 'deafen', 'music', 'previous', 'next', 'navigate'];
  defaults.forEach((action, index) => {
    profile.keys[index] = { action, value: action === 'navigate' ? 'streaming' : '', label: actionLabels[action], color: deckColors[index % deckColors.length] };
  });
  return { version: 1, active: profile.id, profiles: [profile] };
}
export function parseDeck(raw: string | null): DeckData {
  try {
    const data = JSON.parse(raw ?? 'null') as DeckData | null;
    if (!data || data.version !== 1 || !Array.isArray(data.profiles) || !data.profiles.length ||
      !data.profiles.every(p => p && typeof p.id === 'string' && typeof p.name === 'string' &&
        (p.gameId === undefined || typeof p.gameId === 'string') &&
        Array.isArray(p.keys) && p.keys.length === 12 && p.keys.every(k => k && Object.prototype.hasOwnProperty.call(actionLabels, k.action) &&
          typeof k.value === 'string' && typeof k.label === 'string' && deckColors.includes(k.color) &&
          (k.icon === undefined || iconChoices.includes(k.icon))))) return initialDeck();
    return { ...data, active: data.profiles.some(p => p.id === data.active) ? data.active : data.profiles[0].id };
  } catch { return initialDeck(); }
}
export const deckStorageKey = 'onyx-deck-v1';
