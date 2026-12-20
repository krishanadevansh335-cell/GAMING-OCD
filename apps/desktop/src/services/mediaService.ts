import { invoke, isTauri } from '@tauri-apps/api/core';

export interface Metrics {
  cpu_percent: number | null;
  ram_used_mb: number;
  ram_total_mb: number;
}
export interface PowerProfiles {
  available: { id: string; name: string }[];
  active: string | null;
}
export interface ObsStatus {
  available: boolean;
  installation: string | null;
}
export interface MemReductStatus {
  available: boolean;
  installation: string | null;
}

function desktopInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) return Promise.reject(new Error('Available in the desktop app.'));
  return invoke<T>(command, args);
}

export const mediaService = {
  metrics: () => desktopInvoke<Metrics>('get_performance_metrics'),
  reduceMemory: () => desktopInvoke<void>('reduce_app_memory'),
  memReductStatus: () => desktopInvoke<MemReductStatus>('get_mem_reduct_status'),
  runMemReduct: () => desktopInvoke<void>('run_mem_reduct'),
  powerProfiles: () => desktopInvoke<PowerProfiles>('get_power_profiles'),
  setPowerProfile: (id: string) => desktopInvoke<void>('set_power_profile', { id }),
  obsStatus: () => desktopInvoke<ObsStatus>('get_obs_status'),
  openObs: (mode: 'open' | 'stream' | 'record') => desktopInvoke<void>('open_obs', { mode }),
};
