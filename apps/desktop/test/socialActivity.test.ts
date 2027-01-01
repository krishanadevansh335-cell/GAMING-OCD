import { describe, expect, it } from 'vitest';
import { activityForGame, numericId, readActivitySettings } from '../src/services/socialActivity';
import type { Game } from '../src/types/game';

describe('shared game activity', () => {
  it('rejects malformed and overflowing Steam identifiers', () => {
    for (const value of ['', '0', '-1', '1/evil', '18446744073709551616']) expect(numericId(value)).toBe(false);
    expect(numericId('109482476123456789')).toBe(true);
  });
  it('only includes a lobby for the matching Steam game', () => {
    const game = { title: 'Team Fortress 2', provider_game_id: { provider: 'steam', external_id: '440' } } as Game;
    const settings = { share: true, discord: false, discordId: '', steamAppId: '440', steamLobbyId: '12345' };
    expect(activityForGame(game, settings).steam_lobby_id).toBe('12345');
    expect(activityForGame(game, { ...settings, steamAppId: '999' }).steam_lobby_id).toBeNull();
    expect(activityForGame({ ...game, provider_game_id: { provider: 'manual', external_id: '440' } }, settings).steam_app_id).toBeNull();
  });
  it('defaults sharing and Discord to off', () => {
    expect(readActivitySettings().share).toBe(false);
    expect(readActivitySettings().discord).toBe(false);
  });
});
