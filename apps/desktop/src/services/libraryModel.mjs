export function parseLegacyFavoriteIds(rawValue) {
  if (!rawValue) return [];
  try {
    const value = JSON.parse(rawValue);
    return Array.isArray(value) ? [...new Set(value.filter(id => typeof id === 'string'))] : [];
  } catch {
    return [];
  }
}

export function sessionStatusLabel(session) {
  const details = session.details && typeof session.details === 'object' ? session.details : {};
  if (details.recovery === 'interrupted_exit_time_unknown') return 'interrupted (exit time unknown)';
  if (session.status === 'running' && (!details.tracking_owner_identity || !details.tracking_process_identity)) {
    return 'tracking unverified';
  }
  if (session.status === 'client_handoff' && details.verification === 'unverified') return 'unverified handoff';
  return session.status.replaceAll('_', ' ');
}

export function gamePlayStats(sessions = []) {
  const stats = new Map();
  for (const session of sessions) {
    if (session.status !== 'exited' || !session.ended_at) continue;
    const prior = stats.get(session.game_id) ?? { seconds: 0, lastPlayed: '' };
    stats.set(session.game_id, {
      seconds: prior.seconds + Math.max(0, Number(session.playtime_seconds) || 0),
      lastPlayed: session.started_at > prior.lastPlayed ? session.started_at : prior.lastPlayed,
    });
  }
  return stats;
}

export function filterGames(games, { platform = 'All', favoritesOnly = false, query = '', sort = 'az',
  installation = 'all', genre = 'All', collectionIds = null, sessions = [] } = {}) {
  const needle = query.trim().toLowerCase();
  const direction = sort === 'za' ? -1 : 1;
  const stats = gamePlayStats(sessions);
  return games
    .filter(game => (platform === 'All' || (platform === 'Heroic' ? game.launcher === 'Heroic' : game.platform === platform))
      && (!favoritesOnly || game.is_favorite)
      && (installation === 'all' || (installation === 'installed' ? game.is_installed : !game.is_installed))
      && (genre === 'All' || game.metadata?.genres?.includes(genre))
      && (collectionIds === null || collectionIds.includes(game.id))
      && game.title.toLowerCase().includes(needle))
    .slice()
    .sort((a, b) => {
      if (sort === 'playtime') {
        const difference = (stats.get(b.id)?.seconds ?? 0) - (stats.get(a.id)?.seconds ?? 0);
        if (difference) return difference;
      }
      if (sort === 'recent') {
        const difference = (stats.get(b.id)?.lastPlayed ?? '').localeCompare(stats.get(a.id)?.lastPlayed ?? '');
        if (difference) return difference;
      }
      return direction * a.title.localeCompare(b.title);
    });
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
