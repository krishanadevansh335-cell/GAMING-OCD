export function parseLegacyFavoriteIds(rawValue) {
  if (!rawValue) return [];
  try {
    const value = JSON.parse(rawValue);
    return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string'))] : [];
  } catch {
    return [];
  }
}

export function filterGames(games, { platform = 'All', favoritesOnly = false, query = '', sort = 'az' } = {}) {
  const needle = query.trim().toLowerCase();
  const direction = sort === 'za' ? -1 : 1;
  return games
    .filter(game => (platform === 'All' || (platform === 'Heroic' ? game.launcher === 'Heroic' : game.platform === platform))
      && (!favoritesOnly || game.is_favorite)
      && game.title.toLowerCase().includes(needle))
    .slice()
    .sort((a, b) => direction * a.title.localeCompare(b.title));
}

export function describeLaunchOutcome(outcome) {
  if (outcome.status === 'requested') return 'Launch requested.';
  if (outcome.status === 'running') return `${outcome.game_title} is running (process ${outcome.process.pid}).${outcome.tracking_error ? ` Session tracking warning: ${outcome.tracking_error}` : ''}`;
  if (outcome.status === 'exited') {
    return `${outcome.game_title} exited after ${outcome.playtime_seconds}s${outcome.exit_code === null ? '' : ` (code ${outcome.exit_code})`}.${outcome.tracking_error ? ` Session tracking warning: ${outcome.tracking_error}` : ''}`;
  }
  if (outcome.status === 'client_handoff') {
    return `${outcome.game_title} was handed to ${outcome.provider}. Game process start has not been verified.`;
  }
  return `Could not launch ${outcome.game_title ?? 'game'}: ${outcome.reason}`;
}

export async function invokeCommand(invoke, command, args) {
  return await invoke(command, args);
}
