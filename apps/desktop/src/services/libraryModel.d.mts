import type { Game, GameSession, LaunchOutcome, Platform } from '../types/game';

export function parseLegacyFavoriteIds(rawValue: string | null): string[];
export type LibrarySort = 'az' | 'za' | 'recent' | 'playtime';
export function sessionStatusLabel(session: GameSession): string;
export function gamePlayStats(sessions?: GameSession[]): Map<string, { seconds: number; lastPlayed: string }>;
export function filterGames(games: Game[], options?: {
  platform?: Platform | 'All'; favoritesOnly?: boolean; query?: string; sort?: LibrarySort;
  installation?: 'all' | 'installed' | 'uninstalled'; genre?: string;
  collectionIds?: string[] | null; sessions?: GameSession[];
}): Game[];
export function describeLaunchOutcome(outcome: LaunchOutcome): string;
export function invokeCommand<T>(invoke: (command: string, args?: Record<string, unknown>) => Promise<T>, command: string, args?: Record<string, unknown>): Promise<T>;
