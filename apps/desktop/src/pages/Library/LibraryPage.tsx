import React, { useMemo, useState } from 'react';
import { Gamepad2, Heart, Library, Play, RefreshCw, Search, X } from 'lucide-react';
import { useGameStore } from '../../stores/useGameStore';
import { tauriBridge } from '../../services/tauriBridge';
import { Game, Platform } from '../../types/game';

const platforms: Platform[] = ['Steam', 'Epic', 'Gog', 'Heroic', 'Manual'];
const platformLabel = (platform: Platform) => platform === 'Gog' ? 'GOG' : platform;
const favoriteKey = 'gaming-ocd.launcher.favorites';

function readFavorites(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(favoriteKey) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function GameCard({ game, favorite, launching, onFavorite, onLaunch }: {
  game: Game;
  favorite: boolean;
  launching: boolean;
  onFavorite: () => void;
  onLaunch: () => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const steamId = game.platform === 'Steam' ? /^steam_(\d+)$/.exec(game.id)?.[1] : undefined;
  const art = steamId ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${steamId}/header.jpg` : undefined;
  return (
    <article className="group overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900/80 transition hover:border-cyan-700/70">
      <div className="relative flex aspect-[16/8] items-center justify-center overflow-hidden bg-gradient-to-br from-slate-800 via-neutral-900 to-cyan-950">
        <Gamepad2 aria-hidden="true" className="h-12 w-12 text-cyan-300/25" />
        {art && !imageFailed && (
          <img src={art} alt="" onError={() => setImageFailed(true)} className="absolute inset-0 h-full w-full object-cover" />
        )}
        <span className="absolute bottom-3 left-3 rounded-md border border-white/15 bg-black/70 px-2.5 py-1 text-xs font-semibold text-white">
          {platformLabel(game.platform)}
        </span>
        <button
          aria-label={favorite ? `Remove ${game.title} from favorites` : `Add ${game.title} to favorites`}
          aria-pressed={favorite}
          onClick={onFavorite}
          className={`absolute right-3 top-3 rounded-lg border border-white/15 bg-black/65 p-2 transition hover:text-pink-400 ${favorite ? 'text-pink-400' : 'text-neutral-300'}`}
        >
          <Heart className={`h-4 w-4 ${favorite ? 'fill-current' : ''}`} />
        </button>
      </div>
      <div className="flex items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <h3 className="truncate text-base font-bold text-white" title={game.title}>{game.title}</h3>
          <p className="mt-1 text-xs text-neutral-400">Installed · {platformLabel(game.platform)}</p>
        </div>
        <button
          onClick={onLaunch}
          disabled={launching || !tauriBridge.isDesktop}
          title={!tauriBridge.isDesktop ? 'Launch is available in the desktop app' : undefined}
          className="flex shrink-0 items-center gap-2 rounded-lg bg-cyan-400 px-4 py-2 text-sm font-bold text-neutral-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Play className="h-4 w-4 fill-current" /> {launching ? 'Opening' : 'Play'}
        </button>
      </div>
    </article>
  );
}

export const LibraryPage: React.FC = () => {
  const { games, isLoading, libraryError, loadGames } = useGameStore();
  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState<Platform | 'All'>('All');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>(readFavorites);
  const [launching, setLaunching] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [sort, setSort] = useState<'az' | 'za'>('az');

  const visible = useMemo(() => games
    .filter(game => (platform === 'All' || game.platform === platform)
      && (!favoritesOnly || favorites.includes(game.id))
      && game.title.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => (sort === 'az' ? 1 : -1) * a.title.localeCompare(b.title)),
  [games, platform, favoritesOnly, favorites, query, sort]);

  function toggleFavorite(id: string) {
    const next = favorites.includes(id) ? favorites.filter(item => item !== id) : [...favorites, id];
    setFavorites(next);
    try { localStorage.setItem(favoriteKey, JSON.stringify(next)); } catch { /* Storage may be unavailable. */ }
  }

  async function launch(game: Game) {
    setLaunching(game.id);
    setNotice(null);
    try {
      await tauriBridge.openLibraryGame(game.id);
      setNotice({ text: `Launch requested for ${game.title}.`, error: false });
    } catch (error) {
      setNotice({ text: String(error), error: true });
    } finally {
      setLaunching(null);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 p-5 md:p-8">
      <header className="relative overflow-hidden rounded-2xl border border-cyan-900/60 bg-gradient-to-r from-slate-900 via-neutral-900 to-cyan-950 p-6 md:p-8">
        <div className="pointer-events-none absolute -right-8 -top-12 text-cyan-400/10">
          <Gamepad2 className="h-48 w-48" />
        </div>
        <div className="relative">
          <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">
            <Library className="h-4 w-4" /> Game center
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white md:text-4xl">Game Launcher</h1>
          <p className="mt-2 max-w-lg text-sm text-neutral-300">Browse and launch your installed games from Steam, Epic and Heroic in one library.</p>
        </div>
      </header>

      {!tauriBridge.isDesktop && <p className="rounded-lg border border-amber-800/60 bg-amber-950/30 p-3 text-sm text-amber-200">Browser preview · Sample games are shown. Open the desktop app to scan and launch installed games.</p>}
      {libraryError && <p role="alert" className="rounded-lg border border-red-800 bg-red-950/40 p-3 text-sm text-red-200">Library scan failed: {libraryError}</p>}
      {notice && (
        <div role="status" className={`flex items-center justify-between gap-3 rounded-lg border p-3 text-sm ${notice.error ? 'border-red-800 bg-red-950/40 text-red-200' : 'border-emerald-800 bg-emerald-950/40 text-emerald-200'}`}>
          {notice.text}<button aria-label="Dismiss message" onClick={() => setNotice(null)}><X className="h-4 w-4" /></button>
        </div>
      )}

      <section aria-label="Library controls" className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-[180px] flex-1">
            <Search className="absolute left-3 top-3 h-4 w-4 text-neutral-400" />
            <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search games" aria-label="Search games"
              className="w-full rounded-xl border border-neutral-800 bg-neutral-900 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-neutral-500 focus:border-cyan-500 focus:outline-none" />
          </label>
          <button onClick={() => setFavoritesOnly(!favoritesOnly)} aria-pressed={favoritesOnly}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-semibold ${favoritesOnly ? 'border-pink-500/50 bg-pink-950/40 text-pink-300' : 'border-neutral-800 bg-neutral-900 text-neutral-300'}`}>
            <Heart className="h-4 w-4" /> Favorites
          </button>
          <button onClick={() => void loadGames()} disabled={isLoading} className="flex items-center gap-2 rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2.5 text-sm font-semibold text-neutral-300 hover:text-white disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} /> Rescan
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" aria-label="Filter by store">
            {(['All', ...platforms.filter(p => games.some(game => game.platform === p) || platform === p)] as const).map(p => (
              <button key={p} aria-pressed={platform === p} onClick={() => setPlatform(p)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${platform === p ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300' : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:text-white'}`}>
                {p === 'All' ? 'All stores' : platformLabel(p)}
              </button>
            ))}
          </div>
          <select aria-label="Sort games" value={sort} onChange={event => setSort(event.target.value as 'az' | 'za')}
            className="rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-1.5 text-xs text-neutral-300">
            <option value="az">Title A–Z</option><option value="za">Title Z–A</option>
          </select>
        </div>
      </section>
      <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
        <h2 className="text-lg font-bold text-white">Installed library</h2>
        <span className="text-sm text-neutral-400">{visible.length} {visible.length === 1 ? 'game' : 'games'}</span>
      </div>
      {isLoading && games.length === 0 ? <p className="text-neutral-400">Scanning installed games…</p> : visible.length ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {visible.map(game => <GameCard key={game.id} game={game} favorite={favorites.includes(game.id)}
            launching={launching === game.id} onFavorite={() => toggleFavorite(game.id)} onLaunch={() => void launch(game)} />)}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-neutral-700 p-8 text-center">
          <Gamepad2 className="mx-auto mb-3 h-8 w-8 text-neutral-500" />
          <h3 className="font-semibold text-white">{games.length ? 'No matching games' : 'No installed games found'}</h3>
          <p className="mt-2 text-sm text-neutral-400">{games.length ? 'Try another search or store filter.' : 'Install a game with Steam, Epic or Heroic, then rescan.'}</p>
          {games.length > 0 && <button onClick={() => { setQuery(''); setPlatform('All'); setFavoritesOnly(false); }} className="mt-4 text-sm font-semibold text-cyan-300">Clear filters</button>}
        </div>
      )}
    </div>
  );
};
