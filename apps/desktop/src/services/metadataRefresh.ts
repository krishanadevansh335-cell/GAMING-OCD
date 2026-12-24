import { invoke, isTauri } from '@tauri-apps/api/core';

export interface MetadataRefreshResult { updated: number; artwork_updated: number; unavailable: number; error: string | null }
let inFlight: Promise<MetadataRefreshResult> | null = null;
let automatic: Promise<MetadataRefreshResult> | null = null;

export function refreshMetadata(): Promise<MetadataRefreshResult> {
  if (!isTauri()) return Promise.reject(new Error('Metadata refresh requires the desktop app.'));
  inFlight ??= invoke<MetadataRefreshResult>('refresh_steam_metadata').finally(() => { inFlight = null; });
  return inFlight;
}

export function ensureAutomaticMetadata(): Promise<MetadataRefreshResult> {
  automatic ??= refreshMetadata();
  return automatic;
}
