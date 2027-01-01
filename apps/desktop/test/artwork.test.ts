import { afterEach, describe, expect, it, vi } from 'vitest';
import { cachedArtwork, forgetCustomCover, gameCoverUrl, isArtworkReference, rememberCustomCover } from '../src/services/artwork';
import type { Game } from '../src/types/game';
import apexCover from '../src/assets/dashboard/night-operators.png';
import nocturnalCover from '../src/assets/dashboard/crimson-temple.png';

function game(title: string): Game {
  return {
    id: title, title, platform: 'Steam', target: 'NativeWindows', is_favorite: false,
    is_installed: true, provider_game_id: { provider: 'steam', external_id: '123' },
    launch_action: { kind: 'unsupported', reason: 'test' }, launch_arguments: [], legacy_ids: [],
    metadata: { cover_art: 'https://example.com/store.jpg' },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('game cover artwork', () => {
  it('uses the bundled covers for the requested games', async () => {
    expect(gameCoverUrl(game(' Apex Legends '))).toBe(apexCover);
    expect(gameCoverUrl(game('Nocturnal'))).toBe(nocturnalCover);
    expect(apexCover).not.toBe(nocturnalCover);
    await expect(cachedArtwork(apexCover)).resolves.toBe(apexCover);
    await expect(cachedArtwork(nocturnalCover)).resolves.toBe(nocturnalCover);
  });

  it('keeps store art for other games and honors an explicitly saved cover', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    expect(gameCoverUrl(game('Other'))).toBe('https://example.com/store.jpg');
    rememberCustomCover('Apex Legends', 'https://example.com/custom.jpg');
    expect(gameCoverUrl(game('Apex Legends'))).toBe('https://example.com/custom.jpg');
    expect(gameCoverUrl(game('Nocturnal'))).toBe(nocturnalCover);
    forgetCustomCover('Apex Legends');
    expect(gameCoverUrl(game('Apex Legends'))).toBe(apexCover);
  });

  it('accepts only well-formed local artwork references', () => {
    const reference = 'onyx-artwork:' + 'a'.repeat(64);
    expect(isArtworkReference(reference)).toBe(true);
    expect(isArtworkReference('onyx-artwork:../secret')).toBe(false);
    expect(gameCoverUrl({ ...game('Other'), metadata: { cover_art: reference } })).toBe(reference);
    expect(gameCoverUrl({ ...game('Apex Legends'), metadata: {
      cover_art: 'https://cdn.cloudflare.steamstatic.com/custom.jpg', cover_is_custom: true,
    } })).toBe('https://cdn.cloudflare.steamstatic.com/custom.jpg');
  });
});
