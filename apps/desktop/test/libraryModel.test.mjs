import { describe, expect, it } from 'vitest';
import { describeLaunchOutcome, filterGames, invokeCommand, parseLegacyFavoriteIds } from '../src/services/libraryModel.mjs';

const games = [
  { id: 'a', title: 'Apex Legends', platform: 'Steam', launcher: 'Steam', is_favorite: true },
  { id: 'b', title: 'Apex Test', platform: 'Epic', launcher: 'Heroic', is_favorite: false },
  { id: 'c', title: 'Control', platform: 'Gog', launcher: 'Heroic', is_favorite: true },
];

describe('library model', () => {
  it('parses valid legacy favorite IDs and ignores malformed storage', () => {
    expect(parseLegacyFavoriteIds('["old-a", "old-a", 3]')).toEqual(['old-a']);
    expect(parseLegacyFavoriteIds('{bad json')).toEqual([]);
    expect(parseLegacyFavoriteIds(null)).toEqual([]);
  });

  it('composes search, provider filtering, favorite filtering, and sorting', () => {
    expect(filterGames(games, { query: 'apex', platform: 'Heroic' }).map(game => game.id)).toEqual(['b']);
    expect(filterGames(games, { favoritesOnly: true, sort: 'za' }).map(game => game.id)).toEqual(['c', 'a']);
    expect(filterGames(games, { query: 'not here' })).toEqual([]);
  });

  it('does not invent a running state for a store handoff', () => {
    const message = describeLaunchOutcome({ status: 'client_handoff', game_id: 'g', game_title: 'Apex', provider: 'steam' });
    expect(message).toMatch(/handed to steam/);
    expect(message).toMatch(/has not been verified/);
    expect(message).not.toMatch(/PID|process 0/);
  });

  it('preserves IPC persistence errors for the UI', async () => {
    const failure = new Error('database is read-only');
    await expect(invokeCommand(async () => { throw failure; }, 'set_game_favorite', { id: 'g', isFavorite: true }))
      .rejects.toBe(failure);
  });
});
