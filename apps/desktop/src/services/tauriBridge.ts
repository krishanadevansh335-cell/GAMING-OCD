import { AudioDeviceInfo, Game, GameModeConfig, GameSession, LaunchOutcome, LibraryScanResult, MumbleStatus, SystemStats } from '../types/game';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { invokeCommand } from './libraryModel.mjs';

const command = <T>(name: string, args?: Record<string, unknown>): Promise<T> =>
  invokeCommand<T>((commandName, commandArgs) => invoke<T>(commandName, commandArgs), name, args);

export interface HeroicLauncherStatus {
  available: boolean;
  installation: string | null;
}

// Safe IPC abstraction with in-browser mock fallback
export const tauriBridge = {
  async getSystemSummary(): Promise<SystemStats> {
    if (!isTauri()) {
      return {
        os_name: 'Browser Preview',
        hostname: 'Unavailable outside the desktop app',
        arch: 'Unknown',
        active_game_mode: false,
      };
    }
    return await invoke<SystemStats>('get_system_summary');
  },

  async listGames(): Promise<LibraryScanResult> {
    if (isTauri()) {
      return await command<LibraryScanResult>('list_games');
    }
    return { games: [], provider_capabilities: [], scanned_providers: [], provider_errors: [] };
  },

  async initializeLibrary(): Promise<boolean> {
    if (!isTauri()) return false;
    return await command<boolean>('initialize_library');
  },

  async refreshGames(): Promise<LibraryScanResult> {
    if (!isTauri()) throw new Error('Game discovery is available in the desktop app.');
    return await command<LibraryScanResult>('refresh_library');
  },

  async getGameSessions(gameId?: string): Promise<GameSession[]> {
    if (!isTauri()) return [];
    return await command<GameSession[]>('get_game_sessions', { id: gameId ?? null });
  },

  async openLibraryGame(id: string): Promise<LaunchOutcome> {
    return await this.launchGame(id);
  },

  isDesktop: isTauri(),

  async getHeroicStatus(): Promise<HeroicLauncherStatus> {
    if (!isTauri()) return { available: false, installation: null };
    return await invoke<HeroicLauncherStatus>('get_heroic_status');
  },

  async openHeroicLauncher(): Promise<void> {
    if (!isTauri()) throw new Error('Open Heroic is available in the desktop app.');
    await invoke<void>('open_heroic_launcher');
  },

  async setGameFavorite(gameId: string, isFavorite: boolean): Promise<void> {
    if (!isTauri()) throw new Error('Favorites are saved by the desktop app.');
    await command<void>('set_game_favorite', { id: gameId, isFavorite });
  },

  async migrateLegacyFavorites(ids: string[]): Promise<string[]> {
    if (!isTauri() || ids.length === 0) return ids;
    return await command<string[]>('migrate_legacy_favorites', { ids });
  },

  async importManualGame(path: string, title?: string): Promise<Game> {
    if (!isTauri()) throw new Error('Manual game import is available in the desktop app.');
    return await command<Game>('import_manual_game', { path, title: title || null });
  },

  async chooseManualGameExecutable(): Promise<string | null> {
    if (!isTauri()) throw new Error('Manual game import is available in the desktop app.');
    return await command<string | null>('choose_game_executable');
  },

  async launchGame(gameId: string): Promise<LaunchOutcome> {
    if (!isTauri()) throw new Error('Game launch is available in the desktop app.');
    return await command<LaunchOutcome>('launch_game_by_id', { id: gameId, arguments: [] });
  },

  async requestReboot(targetOs: string, confirmation: 'RESTART'): Promise<string> {
    if (!isTauri()) throw new Error('OS handoff is unavailable in browser preview.');
    return await command<string>('request_os_reboot', { targetOs, confirmation });
  },

  async getGameModeConfig(): Promise<GameModeConfig> {
    if (!isTauri()) {
      return {
        keep_running: [
          'discord.exe',
          'discordptb.exe',
          'discordcanary.exe',
          'teamspeak3.exe',
          'steam.exe',
          'steamservice.exe',
          'steamwebhelper.exe',
          'gameoverlayui.exe',
        ],
      };
    }
    return await command<GameModeConfig>('get_gamemode_config');
  },

  async updateGameModeConfig(config: GameModeConfig): Promise<void> {
    if (!isTauri()) return;
    await command<void>('update_gamemode_config', { config });
  },

  async getMumbleStatus(): Promise<MumbleStatus> {
    if (!isTauri()) return { installed: false, running: false };
    return await command<MumbleStatus>('get_mumble_status');
  },

  async launchMumble(): Promise<number> {
    return await command<number>('launch_mumble');
  },

  async listAudioDevices(): Promise<AudioDeviceInfo[]> {
    if (!isTauri()) {
      return [
        { id: 'sim-out', name: 'Speakers (Realtek Audio)', flow: 'Render', status: 'OK' },
        { id: 'sim-in', name: 'Microphone Array', flow: 'Capture', status: 'OK' },
      ];
    }
    return await command<AudioDeviceInfo[]>('list_audio_devices');
  },
};
