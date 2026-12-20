import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export interface CommunicationProfile { id: string; username: string; display_name: string; created_at: string }
export type CommunicationStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'unauthorized';
const call = <T>(name: string, args?: Record<string, unknown>) => {
  if (!isTauri()) return Promise.reject(new Error('Account sign-in is available in the desktop app.'));
  return invoke<T>(name, args);
};
export const communicationService = {
  register: (username: string, password: string) => call<CommunicationProfile>('communication_register', { username, password }),
  login: (username: string, password: string) => call<CommunicationProfile>('communication_login', { username, password }),
  restore: () => call<CommunicationProfile | null>('communication_restore_session'),
  logout: () => call<void>('communication_logout'),
  updateProfile: (displayName: string) => call<CommunicationProfile>('communication_update_profile', { displayName }),
  connectionStatus: () => call<CommunicationStatus>('communication_connection_status'),
  onStatus: (handler: (status: CommunicationStatus) => void) => listen<CommunicationStatus>('communication-status', e => handler(e.payload)),
};
