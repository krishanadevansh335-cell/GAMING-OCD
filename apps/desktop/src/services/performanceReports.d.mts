export function previousGameBenchmark<T extends { game_id: string; created_at: string }>(
  history: T[], current: T
): T | undefined;
