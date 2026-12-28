import { invoke, isTauri } from '@tauri-apps/api/core';

export const onlineVoice = import.meta.env.VITE_VOICE_MODE === 'online';
export interface OnlineVoiceRoom {
  id: string;
  roomName: string;
  name: string;
  participants: Array<{ identity: string; name: string }>;
}

export async function requestOnlineVoice<T>(roomId?: string): Promise<T> {
  if (!isTauri()) throw new Error('Online voice requires the desktop app.');
  return invoke<T>('online_voice_request', { roomId: roomId ?? null });
}

export interface OnlineSquad { id: string; name: string; ownerId: string }
export async function squadAction(action: 'list' | 'create' | 'room' | 'add' | 'remove', value: string, squadId?: string) {
  if (!isTauri()) throw new Error('Online squads require the desktop app.');
  return invoke('online_squad_action', { action, value, squadId: squadId ?? null });
}
