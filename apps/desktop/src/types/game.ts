export type Platform = 'Steam' | 'Heroic' | 'Epic' | 'Gog' | 'Manual';

export interface Game {
  id: string;
  title: string;
  platform: Platform;
  target: 'NativeWindows' | 'NativeLinux' | string;
  is_favorite: boolean;
  banner_image?: string;
  compatibility?: {
    status: 'Verified' | 'Playable' | 'Borked';
    anticheat_supported: boolean;
  };
}

export interface SystemStats {
  os_name: string;
  hostname: string;
  arch: string;
  active_game_mode: boolean;
}

export interface LaunchResult {
  pid: number;
  game_title: string;
  suspended_count: number;
  status: string;
}

export interface GameModeConfig {
  keep_running: string[];
}

export interface MumbleStatus {
  installed: boolean;
  running: boolean;
  install_path?: string;
}

export interface AudioDeviceInfo {
  id: string;
  name: string;
  flow: 'Render' | 'Capture' | string;
  status: string;
}
