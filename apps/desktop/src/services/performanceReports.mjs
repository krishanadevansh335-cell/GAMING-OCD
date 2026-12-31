export function previousGameBenchmark(history, current) {
  const time = Date.parse(current.created_at);
  if (!Number.isFinite(time)) return undefined;
  return history
    .filter(entry => entry.game_id === current.game_id && Date.parse(entry.created_at) < time)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
}
