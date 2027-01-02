import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

export interface CommunicationProfile { id: string; username: string; display_name: string; created_at: string; needs_username?: boolean }
export type CommunicationStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'unauthorized';
export type ApiMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE';
const call = <T>(name: string, args?: Record<string, unknown>) => {
  if (!isTauri()) return Promise.reject(new Error('Account sign-in is available in the desktop app.'));
  return invoke<T>(name, args);
};
export const communicationService = {
  register: (username: string, email: string, password: string) => call<CommunicationProfile>('communication_register', { username, email, password }),
  login: (emailOrUsername: string, password: string) => call<CommunicationProfile>('communication_login', { emailOrUsername, password }),
  googleLogin: () => call<CommunicationProfile>('communication_google_login'),
  restore: () => call<CommunicationProfile | null>('communication_restore_session'),
  storageWarning: () => call<string | null>('communication_storage_warning'),
  logout: () => call<void>('communication_logout'),
  updateProfile: (displayName: string) => call<CommunicationProfile>('communication_update_profile', { displayName }),
  chooseUsername: (username: string) => call<CommunicationProfile>('communication_api_request', { method: 'PATCH', path: '/v1/me', body: { username } }),
  api: <T>(method: ApiMethod, path: string, body?: unknown) => call<T>('communication_api_request', { method, path, body: body ?? null }),
  onEvent: (handler: (event: Record<string, unknown>) => void) => listen<Record<string, unknown>>('communication-event', e => handler(e.payload)),
  connectionStatus: () => call<CommunicationStatus>('communication_connection_status'),
  onStatus: (handler: (status: CommunicationStatus) => void) => listen<CommunicationStatus>('communication-status', e => handler(e.payload)),
};
