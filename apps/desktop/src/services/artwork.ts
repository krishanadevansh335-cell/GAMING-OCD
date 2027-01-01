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

export function isArtworkReference(value: string | null | undefined): value is string {
  return !!value && (value.startsWith('https://') || /^onyx-artwork:[a-f0-9]{64}$/.test(value));
}

function customCoverFor(gameId: string): string | undefined {
  try {
    const covers = JSON.parse(localStorage.getItem(customCoverKey) ?? '{}') as Record<string, string>;
    const url = covers[gameId];
    return isArtworkReference(url) ? url : undefined;
  } catch { return undefined; }
}

export function forgetCustomCover(gameId: string): void {
  try {
    const covers = JSON.parse(localStorage.getItem(customCoverKey) ?? '{}') as Record<string, string>;
    delete covers[gameId];
    localStorage.setItem(customCoverKey, JSON.stringify(covers));
  } catch { /* Storage may be unavailable. */ }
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
  const custom = customCoverFor(game.id);
  if (custom) return custom;
  if ((game.metadata?.cover_is_custom || game.metadata?.cover_art?.startsWith('onyx-artwork:')) && isArtworkReference(game.metadata?.cover_art)) return game.metadata.cover_art;
  if (bundled) return bundled;
  if (isArtworkReference(game.metadata?.cover_art)) return game.metadata.cover_art;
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
    for (const url of [gameCoverUrl(game), game.metadata?.background_art]) {
      if (isArtworkReference(url) && !bundledCoverUrls.has(url) && !prefetched.has(url)) {
        prefetched.add(url);
        void cachedArtwork(url).catch(() => { prefetched.delete(url); });
      }
    }
  }
}
