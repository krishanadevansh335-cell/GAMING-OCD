import { invoke, isTauri } from '@tauri-apps/api/core';

export interface Metrics {
  cpu_percent: number | null;
  ram_used_mb: number;
  ram_total_mb: number;
}
export interface GpuSample {
  name: string;
  utilization_percent: number | null;
  temperature_celsius: number | null;
  memory_used_mib: number | null;
  memory_total_mib: number | null;
}
export interface PowerProfiles {
  available: { id: string; name: string }[];
  active: string | null;
}
export interface ObsStatus {
  available: boolean;
  installation: string | null;
}
export interface ObsOverview {
  connected: boolean;
  recording_active: boolean;
  streaming_active: boolean;
  current_scene: string | null;
  scenes: string[];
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
  gpuMetrics: () => desktopInvoke<GpuSample[]>('get_gpu_metrics'),
  reduceMemory: () => desktopInvoke<void>('reduce_app_memory'),
  memReductStatus: () => desktopInvoke<MemReductStatus>('get_mem_reduct_status'),
  runMemReduct: () => desktopInvoke<void>('run_mem_reduct'),
  powerProfiles: () => desktopInvoke<PowerProfiles>('get_power_profiles'),
  setPowerProfile: (id: string) => desktopInvoke<void>('set_power_profile', { id }),
  obsStatus: () => desktopInvoke<ObsStatus>('get_obs_status'),
  openObs: (mode: 'open' | 'stream' | 'record') => desktopInvoke<void>('open_obs', { mode }),
  obsConnection: () => desktopInvoke<{ host: string; port: number }>('get_obs_connection'),
  obsSaveConnection: (host: string, port: number) => desktopInvoke<void>('save_obs_connection', { host, port }),
  obsOverview: (port: number, password: string, host = '127.0.0.1') => desktopInvoke<ObsOverview>('obs_overview', { port, password, host }),
  obsSavePassword: (password: string, host: string, port: number) => desktopInvoke<void>('save_obs_password', { password, host, port }),
  obsClearPassword: (host: string, port: number) => desktopInvoke<void>('clear_obs_password', { host, port }),
  obsHasPassword: (host: string, port: number) => desktopInvoke<boolean>('has_obs_password', { host, port }),
  obsControl: (
    action: 'status' | 'stream_status' | 'start_record' | 'stop_record' | 'start_stream' | 'stop_stream' | 'list_scenes' | 'set_scene',
    port: number,
    password: string,
    sceneName?: string,
    host = '127.0.0.1',
  ) => desktopInvoke<Record<string, unknown>>('obs_control', { action, port, password, sceneName, host }),
};
