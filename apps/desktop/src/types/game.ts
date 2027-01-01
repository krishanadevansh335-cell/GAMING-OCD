export type Platform = 'Steam' | 'Heroic' | 'Epic' | 'Gog' | 'Ubisoft' | 'BattleNet' | 'Ea' | 'Riot' | 'Xbox' | 'Amazon' | 'Itch' | 'Manual';

export interface GameCollection {
  id: number;
  name: string;
  game_ids: string[];
}

export interface Game {
  id: string;
  title: string;
  platform: Platform;
  launcher?: string | null;
  target: 'NativeWindows' | 'NativeLinux' | string;
  is_favorite: boolean;
  is_installed: boolean;
  provider_game_id: { provider: 'steam' | 'epic' | 'heroic' | 'ubisoft' | 'battlenet' | 'ea' | 'riot' | 'xbox' | 'amazon' | 'itch' | 'manual'; external_id: string };
  launch_action: { kind: 'executable'; path: string } | { kind: 'store_uri'; uri: string } | { kind: 'riot_client'; path: string; product: string; patchline: string } | { kind: 'xbox_app'; aumid: string } | { kind: 'unsupported'; reason: string };
  install_directory?: string | null;
  launch_arguments: string[];
  legacy_ids: string[];
  banner_image?: string;
  metadata?: {
    cover_art?: string | null; cover_is_custom?: boolean; background_art?: string | null; icon_art?: string | null;
    description?: string | null; developer?: string | null; publisher?: string | null;
    release_date?: string | null; genres?: string[]; source?: string | null; source_url?: string | null;
  };
}

export interface LibraryScanResult {
  games: Game[];
  provider_capabilities: { provider: string; capabilities: { discover_installed: boolean; launch: boolean; import_manual_game: boolean; metadata: boolean; install: boolean; update: boolean } }[];
  scanned_providers: string[];
  provider_errors: { provider: string; message: string }[];
}

export interface SystemStats {
  os_name: string;
  hostname: string;
  arch: string;
  active_game_mode: boolean;
  bazzite?: boolean;
  steam_gaming_mode?: boolean;
}

export type LaunchOutcome =
  | { status: 'requested'; game_id: string; launch_token?: string }
  | { status: 'client_handoff'; game_id: string; game_title: string; provider: string }
  | { status: 'running'; game_id: string; game_title: string; process: { pid: number; launch_token: string }; session_id: string; tracking_error?: string | null }
  | { status: 'exited'; game_id: string; game_title: string; process: { pid: number; launch_token: string }; exit_code: number | null; playtime_seconds: number; tracking_error?: string | null }
  | { status: 'failed'; game_id: string; game_title: string | null; reason: string };

export interface GameSession {
  id: string;
  game_id: string;
  status: 'requested' | 'client_handoff' | 'running' | 'exited' | 'failed';
  started_at: string;
  ended_at: string | null;
  playtime_seconds: number;
  process_pid: number | null;
  details: unknown;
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
