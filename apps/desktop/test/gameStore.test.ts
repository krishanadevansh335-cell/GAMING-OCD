import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { bridge } = vi.hoisted(() => ({
  bridge: {
    isDesktop: true,
    launchGame: vi.fn(),
    setGameFavorite: vi.fn(),
    getGameSessions: vi.fn(),
    initializeLibrary: vi.fn(),
    listGames: vi.fn(),
    refreshGames: vi.fn(),
    migrateLegacyFavorites: vi.fn(),
  },
}));

vi.mock('../src/services/tauriBridge', () => ({ tauriBridge: bridge }));

import { useGameStore } from '../src/stores/useGameStore';

describe('game store lifecycle', () => {
  beforeEach(() => {
    bridge.launchGame.mockReset();
    bridge.setGameFavorite.mockReset();
    bridge.initializeLibrary.mockReset();
    bridge.listGames.mockReset();
    bridge.getGameSessions.mockReset();
    bridge.migrateLegacyFavorites.mockReset();
    useGameStore.setState({ activeSession: null, games: [], selectedGame: null });
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('keeps favorite IDs that cannot yet be mapped to an installed provider game', async () => {
    const key = 'gaming-ocd.launcher.favorites';
    localStorage.setItem(key, JSON.stringify(['steam_1', 'heroic_2']));
    bridge.initializeLibrary.mockResolvedValueOnce(true);
    bridge.migrateLegacyFavorites.mockResolvedValueOnce(['heroic_2']);
    bridge.listGames.mockResolvedValueOnce({ games: [], provider_capabilities: [], scanned_providers: [], provider_errors: [] });
    bridge.getGameSessions.mockResolvedValueOnce([]);
    await useGameStore.getState().loadGames();
    expect(localStorage.getItem(key)).toBe(JSON.stringify(['heroic_2']));
  });

  it('keeps a verified exit when the launch command response arrives later', async () => {
    let resolveLaunch!: (outcome: { status: 'running'; game_id: string; game_title: string; process: { pid: number; launch_token: string }; session_id: string; tracking_error: null }) => void;
    bridge.launchGame.mockImplementation(() => new Promise(resolve => { resolveLaunch = resolve; }));
    const launch = useGameStore.getState().launchCurrentGame('game-1');
    await vi.waitFor(() => expect(bridge.launchGame).toHaveBeenCalledOnce());
    const running = {
      status: 'running' as const,
      game_id: 'game-1',
      game_title: 'Game One',
      process: { pid: 1234, launch_token: 'session-1' },
      session_id: 'session-1',
      tracking_error: null,
    };
    useGameStore.getState().updateLaunchLifecycle(running);
    useGameStore.getState().updateLaunchLifecycle({
      status: 'exited',
      game_id: 'game-1',
      game_title: 'Game One',
      process: running.process,
      exit_code: 0,
      playtime_seconds: 8,
    });
    resolveLaunch(running);
    await launch;
    expect(useGameStore.getState().activeSession?.status).toBe('exited');
  });

  it('does not change favorite state when database persistence fails', async () => {
    const game = {
      id: 'game-1', title: 'Game One', platform: 'Manual' as const,
      target: 'NativeWindows', is_favorite: false, is_installed: true,
      provider_game_id: { provider: 'manual' as const, external_id: 'one' },
      launch_action: { kind: 'executable' as const, path: 'game.exe' },
      launch_arguments: [], legacy_ids: [],
    };
    bridge.setGameFavorite.mockRejectedValueOnce(new Error('database is read-only'));
    useGameStore.setState({ games: [game] });
    await expect(useGameStore.getState().setFavorite(game, true)).rejects.toThrow('database is read-only');
    expect(useGameStore.getState().games[0].is_favorite).toBe(false);
  });
});
