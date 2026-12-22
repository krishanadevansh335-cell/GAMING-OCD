export type VoiceConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
export function effectiveMicEnabled(muted: boolean, deafened: boolean): boolean;
export function nextDeafenState(deafened: boolean): boolean;
