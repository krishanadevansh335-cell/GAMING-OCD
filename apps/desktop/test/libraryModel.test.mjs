import { describe, expect, it } from 'vitest';
import { describeLaunchOutcome, filterGames, gamePlayStats, invokeCommand, parseLegacyFavoriteIds, sessionStatusLabel } from '../src/services/libraryModel.mjs';

const games = [
  { id: 'a', title: 'Apex Legends', platform: 'Steam', launcher: 'Steam', is_favorite: true },
  { id: 'b', title: 'Apex Test', platform: 'Epic', launcher: 'Heroic', is_favorite: false },
  { id: 'c', title: 'Control', platform: 'Gog', launcher: 'Heroic', is_favorite: true },
];

describe('library model', () => {
  it('labels legacy and interrupted sessions without claiming a verified running game', () => {
    expect(sessionStatusLabel({ status: 'running', details: {} })).toBe('tracking unverified');
    expect(sessionStatusLabel({ status: 'running', details: { tracking_owner_identity: 'a', tracking_process_identity: 'b' } })).toBe('running');
    expect(sessionStatusLabel({ status: 'failed', details: { recovery: 'interrupted_exit_time_unknown' } })).toBe('interrupted (exit time unknown)');
    expect(sessionStatusLabel({ status: 'client_handoff', details: { verification: 'unverified' } })).toBe('unverified handoff');
  });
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

  it('combines collections, genres and installation filters with verified playtime sorting', () => {
    const entries = games.map((g, i) => ({ ...g, is_installed: i !== 2, metadata: { genres: i ? ['Action'] : ['RPG'] } }));
    const sessions = [
      { game_id: 'b', status: 'exited', ended_at: '2026-01-02', started_at: '2026-01-01', playtime_seconds: 120 },
      { game_id: 'a', status: 'client_handoff', ended_at: null, started_at: '2026-01-03', playtime_seconds: 900 },
    ];
    expect(gamePlayStats(sessions).get('a')).toBeUndefined();
    expect(filterGames(entries, { sort: 'playtime', sessions }).map(g => g.id)).toEqual(['b', 'a', 'c']);
    expect(filterGames(entries, { genre: 'Action', installation: 'installed', collectionIds: ['b', 'c'] }).map(g => g.id)).toEqual(['b']);
    expect(filterGames(entries, { collectionIds: [] })).toEqual([]);
  });

  it('sorts recent sessions independently of playtime and ignores handoffs', () => {
    const sessions = [
      { game_id: 'a', status: 'exited', started_at: '2026-01-01', ended_at: '2026-01-02', playtime_seconds: 600 },
      { game_id: 'b', status: 'exited', started_at: '2026-02-01', ended_at: '2026-02-02', playtime_seconds: 10 },
      { game_id: 'c', status: 'client_handoff', started_at: '2026-03-01', ended_at: '2026-03-02', playtime_seconds: 900 },
    ];
    expect(filterGames(games, { sort: 'recent', sessions }).map(g => g.id)).toEqual(['b', 'a', 'c']);
    expect(filterGames(games, { sort: 'playtime', sessions }).map(g => g.id)).toEqual(['a', 'b', 'c']);
  });

  it('preserves IPC persistence errors for the UI', async () => {
    const failure = new Error('database is read-only');
    await expect(invokeCommand(async () => { throw failure; }, 'set_game_favorite', { id: 'g', isFavorite: true }))
      .rejects.toBe(failure);
  });
});
