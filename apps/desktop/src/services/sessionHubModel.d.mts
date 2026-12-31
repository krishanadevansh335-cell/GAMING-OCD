import type { Game, GameSession } from '../types/game';
export function selectSessionGame(games: Game[], selectedId: string, runningId: string | null): Game | null;
export function latestCompletedSession(sessions: GameSession[], gameId?: string): GameSession | null;
