export type ListenerAudioKind = 'voice' | 'stream';
export interface ListenerAudioLevel { volume: number; muted: boolean }

export const defaultListenerAudio: ListenerAudioLevel = { volume: 100, muted: false };

export function listenerAudioKey(kind: ListenerAudioKind, identity: string) {
  return `${kind}:${identity}`;
}

export function applyListenerAudioLevel(
  output: Pick<HTMLAudioElement, 'volume' | 'muted'>,
  level: ListenerAudioLevel,
  deafened: boolean,
) {
  output.volume = level.volume / 100;
  output.muted = deafened || level.muted;
}
