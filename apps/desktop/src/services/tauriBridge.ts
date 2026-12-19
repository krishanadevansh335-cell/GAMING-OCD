import { AudioDeviceInfo, Game, GameModeConfig, LaunchResult, MumbleStatus, SystemStats } from '../types/game';
import { invoke, isTauri } from '@tauri-apps/api/core';

// Safe IPC abstraction with in-browser mock fallback
export const tauriBridge = {
  async getSystemSummary(): Promise<SystemStats> {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<SystemStats>('get_system_summary');
    } catch {
      return {
        os_name: 'Windows 11 / Bazzite Hybrid',
        hostname: 'Gaming-Host',
        arch: 'x86_64',
        active_game_mode: true,
      };
    }
  },

  async listGames(): Promise<Game[]> {
    if (isTauri()) {
      return await invoke<Game[]>('list_games');
    } else {
      return [
        {
          id: 'steam_cyberpunk',
          title: 'Cyberpunk 2077',
          platform: 'Steam',
          target: 'NativeWindows',
          is_favorite: true,
          compatibility: { status: 'Verified', anticheat_supported: true },
        },
        {
          id: 'steam_elden_ring',
          title: 'Elden Ring',
          platform: 'Steam',
          target: 'NativeLinux',
          is_favorite: true,
          compatibility: { status: 'Verified', anticheat_supported: true },
        },
        {
          id: 'heroic_witcher',
          title: 'The Witcher 3: Wild Hunt',
          platform: 'Heroic',
          target: 'NativeWindows',
          is_favorite: false,
          compatibility: { status: 'Playable', anticheat_supported: true },
        },
      ];
    }
  },

  async openLibraryGame(id: string): Promise<void> {
    if (!isTauri()) {
      throw new Error('Launch is available in the desktop app.');
    }
    await invoke('open_library_game', { id });
  },

  isDesktop: isTauri(),

  async launchGame(gameId: string): Promise<LaunchResult> {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<LaunchResult>('launch_game_by_id', { id: gameId });
    } catch {
      return {
        pid: 1337,
        game_title: gameId,
        suspended_count: 14,
        status: 'Active (Auto-resume watcher monitoring PID)',
      };
    }
  },

  async requestReboot(targetOs: string): Promise<string> {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<string>('request_os_reboot', { targetOs });
    } catch {
      return `[Dev Simulation] Reboot target ${targetOs} scheduled successfully`;
    }
  },

  async getGameModeConfig(): Promise<GameModeConfig> {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<GameModeConfig>('get_gamemode_config');
    } catch {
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
  },

  async updateGameModeConfig(config: GameModeConfig): Promise<void> {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke<void>('update_gamemode_config', { config });
    } catch {
      console.log('[Dev Simulation] Updated GameMode config:', config);
    }
  },

  async getMumbleStatus(): Promise<MumbleStatus> {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<MumbleStatus>('get_mumble_status');
    } catch {
      return { installed: false, running: false };
    }
  },

  async launchMumble(): Promise<number> {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<number>('launch_mumble');
  },

  async listAudioDevices(): Promise<AudioDeviceInfo[]> {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      return await invoke<AudioDeviceInfo[]>('list_audio_devices');
    } catch {
      return [
        { id: 'sim-out', name: 'Speakers (Realtek Audio)', flow: 'Render', status: 'OK' },
        { id: 'sim-in', name: 'Microphone Array', flow: 'Capture', status: 'OK' },
      ];
    }
  },
};
