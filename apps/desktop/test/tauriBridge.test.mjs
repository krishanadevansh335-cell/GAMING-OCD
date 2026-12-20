import { beforeEach, describe, expect, it, vi } from 'vitest';

const { invokeMock, isTauriMock } = vi.hoisted(() => ({
  invokeMock: vi.fn(),
  isTauriMock: vi.fn(() => true),
}));

vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock, isTauri: isTauriMock }));

import { tauriBridge } from '../src/services/tauriBridge';

describe('Tauri library bridge', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    isTauriMock.mockReturnValue(true);
  });

  it('loads the database-backed library without starting a provider scan', async () => {
    const result = { games: [], provider_capabilities: [], scanned_providers: [], provider_errors: [] };
    invokeMock.mockResolvedValueOnce(result);
    await expect(tauriBridge.listGames()).resolves.toEqual(result);
    expect(invokeMock).toHaveBeenCalledWith('list_games', undefined);
  });

  it('returns unresolved legacy favorites for retry after a provider becomes available', async () => {
    invokeMock.mockResolvedValueOnce(['legacy-game-2']);
    await expect(tauriBridge.migrateLegacyFavorites(['steam_1', 'legacy-game-2']))
      .resolves.toEqual(['legacy-game-2']);
    expect(invokeMock).toHaveBeenCalledWith('migrate_legacy_favorites', { ids: ['steam_1', 'legacy-game-2'] });
  });

  it('loads the saved library without a rescan and exposes explicit refresh and history commands', async () => {
    const scan = { games: [], provider_capabilities: [], scanned_providers: [], provider_errors: [] };
    const sessions = [];
    invokeMock.mockResolvedValueOnce(false).mockResolvedValueOnce(scan).mockResolvedValueOnce(scan).mockResolvedValueOnce(sessions);
    await expect(tauriBridge.initializeLibrary()).resolves.toBe(false);
    await expect(tauriBridge.listGames()).resolves.toEqual(scan);
    await expect(tauriBridge.refreshGames()).resolves.toEqual(scan);
    await expect(tauriBridge.getGameSessions()).resolves.toEqual(sessions);
    expect(invokeMock.mock.calls).toEqual([
      ['initialize_library', undefined],
      ['list_games', undefined],
      ['refresh_library', undefined],
      ['get_game_sessions', { id: null }],
    ]);
  });

  it('opens the native manual import picker and imports the selected path', async () => {
    invokeMock.mockResolvedValueOnce('C:/Games/Apex.exe').mockResolvedValueOnce({ id: 'apex', title: 'Apex' });
    await expect(tauriBridge.chooseManualGameExecutable()).resolves.toBe('C:/Games/Apex.exe');
    await expect(tauriBridge.importManualGame('C:/Games/Apex.exe')).resolves.toMatchObject({ title: 'Apex' });
    expect(invokeMock).toHaveBeenNthCalledWith(1, 'choose_game_executable', undefined);
    expect(invokeMock).toHaveBeenNthCalledWith(2, 'import_manual_game', { path: 'C:/Games/Apex.exe', title: null });
  });

  it('returns typed launch outcomes without changing a handoff into a process', async () => {
    const handoff = { status: 'client_handoff', game_id: 'g', game_title: 'Apex', provider: 'steam' };
    invokeMock.mockResolvedValueOnce(handoff);
    await expect(tauriBridge.launchGame('g')).resolves.toEqual(handoff);
    expect(invokeMock).toHaveBeenCalledWith('launch_game_by_id', { id: 'g', arguments: [] });
  });

  it('surfaces favorite persistence errors', async () => {
    const failure = new Error('disk full');
    invokeMock.mockRejectedValueOnce(failure);
    await expect(tauriBridge.setGameFavorite('g', true)).rejects.toBe(failure);
  });
});
