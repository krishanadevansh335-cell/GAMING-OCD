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
  try {
    return await invoke<T>('online_voice_request', { roomId: roomId ?? null });
  } catch (error) {
    if (roomId && typeof error === 'string' &&
      (error === 'Voice connection failed.' || error.startsWith('Voice temporarily unavailable;'))) {
      throw new Error('Voice service is temporarily unavailable. Try joining again.');
    }
    throw error;
  }
}

export interface OnlineSquad { id: string; name: string; ownerId: string }
export async function squadAction(action: 'list' | 'create' | 'room' | 'add' | 'remove', value: string, squadId?: string) {
  if (!isTauri()) throw new Error('Online squads require the desktop app.');
  return invoke('online_squad_action', { action, value, squadId: squadId ?? null });
}
