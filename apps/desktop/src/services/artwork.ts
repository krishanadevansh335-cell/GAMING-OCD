import { invoke, isTauri } from '@tauri-apps/api/core';
import type { Game } from '../types/game';
import apexCover from '../assets/dashboard/night-operators.png';
import nocturnalCover from '../assets/dashboard/crimson-temple.png';

const bundledCovers = new Map([
  ['apex legends', apexCover],
  ['nocturnal', nocturnalCover],
]);
const bundledCoverUrls = new Set(bundledCovers.values());
const customCoverKey = 'gcc.custom-cover-urls';

function customCoverFor(gameId: string): string | undefined {
  try {
    const covers = JSON.parse(localStorage.getItem(customCoverKey) ?? '{}') as Record<string, string>;
    const url = covers[gameId];
    return typeof url === 'string' && url.startsWith('https://') ? url : undefined;
  } catch { return undefined; }
}

export function rememberCustomCover(gameId: string, url: string): void {
  try {
    const covers = JSON.parse(localStorage.getItem(customCoverKey) ?? '{}') as Record<string, string>;
    localStorage.setItem(customCoverKey, JSON.stringify({ ...covers, [gameId]: url }));
  } catch { /* Storage may be unavailable in a restricted webview. */ }
}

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
  const bundled = bundledCovers.get(game.title.trim().toLowerCase());
  if (bundled) return customCoverFor(game.id) ?? bundled;
  if (game.metadata?.cover_art?.startsWith('https://')) return game.metadata.cover_art;
  const id = game.provider_game_id.external_id;
  return game.platform === 'Steam' && /^\d{1,10}$/.test(id)
    ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg` : undefined;
}

export function cachedArtwork(url: string): Promise<string> {
  if (bundledCoverUrls.has(url)) return Promise.resolve(url);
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
    if (url && !bundledCoverUrls.has(url) && !prefetched.has(url)) {
      prefetched.add(url);
      void cachedArtwork(url).catch(() => { prefetched.delete(url); });
    }
  }
}
