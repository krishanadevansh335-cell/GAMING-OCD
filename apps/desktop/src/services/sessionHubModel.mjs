// Keep the hub focused on the verified running game when one exists.
export function selectSessionGame(games, selectedId, runningId) {
  const playable = games.filter(game => game.is_installed && game.launch_action.kind !== 'unsupported');
  return playable.find(game => game.id === (runningId ?? selectedId)) ?? playable[0] ?? null;
}

export function latestCompletedSession(sessions, gameId) {
  if (!gameId) return null;
  return sessions.filter(session => session.game_id === gameId && session.status === 'exited')
    .sort((a, b) => Date.parse(b.ended_at ?? b.started_at) - Date.parse(a.ended_at ?? a.started_at))[0] ?? null;
}
