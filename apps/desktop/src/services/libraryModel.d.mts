import type { Game, LaunchOutcome, Platform } from '../types/game';

export function parseLegacyFavoriteIds(rawValue: string | null): string[];
export function filterGames(games: Game[], options?: { platform?: Platform | 'All'; favoritesOnly?: boolean; query?: string; sort?: 'az' | 'za' }): Game[];
export function describeLaunchOutcome(outcome: LaunchOutcome): string;
export function invokeCommand<T>(invoke: (command: string, args?: Record<string, unknown>) => Promise<T>, command: string, args?: Record<string, unknown>): Promise<T>;
