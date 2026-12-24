import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Game } from '../types/game';

// Bound concurrent downloads when a large library is opened.
const pending = new Map<string, Promise<string>>();
const prefetched = new Set<string>();
const queue: (() => void)[] = [];
let active = 0;
function schedule<T>(work: () => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const run = () => {
      active++;
      void work().then(resolve, reject).finally(() => { active--; queue.shift()?.(); });
    };
    if (active < 3) run(); else queue.push(run);
  });
}

export function gameCoverUrl(game: Game): string | undefined {
  if (game.metadata?.cover_art?.startsWith('https://')) return game.metadata.cover_art;
  const id = game.provider_game_id.external_id;
  return game.platform === 'Steam' && /^\d{1,10}$/.test(id)
    ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg` : undefined;
}

export function cachedArtwork(url: string): Promise<string> {
  if (!isTauri()) return Promise.reject(new Error('Offline artwork requires the desktop app.'));
  let request = pending.get(url);
  if (!request) {
    request = schedule(() => invoke<string>('get_cached_artwork', { url }))
      .finally(() => { pending.delete(url); });
    pending.set(url, request);
  }
  return request;
}

export function prefetchGameCovers(games: Game[]): void {
  if (!isTauri()) return;
  for (const game of games) {
    if (!game.is_installed && !game.metadata?.cover_art) continue;
    const url = gameCoverUrl(game);
    if (url && !prefetched.has(url)) {
      prefetched.add(url);
      void cachedArtwork(url).catch(() => { prefetched.delete(url); });
    }
  }
}
