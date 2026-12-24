import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { FilePlus2, Gamepad2, Heart, Library, Play, RefreshCw, Search, X } from 'lucide-react';
import { useGameStore } from '../../stores/useGameStore';
import { tauriBridge } from '../../services/tauriBridge';
import { Game, GameCollection, Platform } from '../../types/game';
import { HeroicLauncherStatus } from '../../services/tauriBridge';
import { describeLaunchOutcome, filterGames } from '../../services/libraryModel.mjs';
import type { LibrarySort } from '../../services/libraryModel.mjs';
import { CollectionManager } from './CollectionManager';
import { Artwork } from '../../components/Artwork';
import { gameCoverUrl } from '../../services/artwork';
import { ensureAutomaticMetadata, refreshMetadata } from '../../services/metadataRefresh';
import { displayFontForGame } from '../../services/adaptiveTypography';
import { useAppearanceStore } from '../../stores/useAppearanceStore';

const platforms: Platform[] = ['Steam', 'Epic', 'Gog', 'Heroic', 'Manual'];
const platformLabel = (platform: Platform) => platform === 'Gog' ? 'GOG' : platform;
const isUnverifiedSteamConfigEntry = (game: Game) =>
  game.platform === 'Steam'
  && !game.is_installed
  && game.title.startsWith('Steam App ')
  && game.launch_action.kind === 'unsupported';

function GameCard({ game, favorite, launching, onFavorite, onLaunch, onCoverSaved, onProfile }: {
  game: Game;
  favorite: boolean;
  launching: boolean;
  onFavorite: () => void;
  onLaunch: () => void;
  onCoverSaved?: () => Promise<void>;
  onProfile: () => void;
}) {
  const typography = useAppearanceStore(s => s.typography);
  const [editingCover, setEditingCover] = useState(false);
  const [coverUrl, setCoverUrl] = useState('');
  const [coverError, setCoverError] = useState('');
  const art = gameCoverUrl(game);
  const launchUnavailable = !game.is_installed || game.launch_action.kind === 'unsupported';
  async function saveCover(event: React.FormEvent) {
    event.preventDefault();
    try {
      setCoverError('');
      await invoke('set_game_cover', { id: game.id, url: coverUrl });
      setEditingCover(false);
      await onCoverSaved?.();
    } catch (e) { setCoverError(String(e)); }
  }
  return (
    <article className="group overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-900/80 transition hover:border-cyan-700/70">
      <div className="relative flex aspect-[16/8] items-center justify-center overflow-hidden bg-gradient-to-br from-slate-800 via-neutral-900 to-cyan-950">
        <Gamepad2 aria-hidden="true" className="h-12 w-12 text-cyan-300/25" />
        {art && (
          <Artwork src={art} className="absolute inset-0 h-full w-full object-cover" />
        )}
        <span className="absolute bottom-3 left-3 rounded-md border border-white/15 bg-black/70 px-2.5 py-1 text-xs font-semibold text-white">
          {game.launcher === 'Heroic' ? `Heroic · ${platformLabel(game.platform)}` : platformLabel(game.platform)}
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
          <h3 className="gcc-game-display truncate text-base font-bold text-white" style={{ fontFamily: displayFontForGame(game, typography) }} title={game.title}>{game.title}</h3>
          <p className="mt-1 text-xs text-neutral-400">{game.is_installed ? 'Installed' : 'Install not detected'} · {platformLabel(game.platform)}{game.launcher === 'Heroic' ? ' via Heroic' : ''}</p>
        </div>
        <button
          onClick={onLaunch}
          disabled={launching || !tauriBridge.isDesktop || launchUnavailable}
          title={!tauriBridge.isDesktop
            ? 'Launch is available in the desktop app'
            : !game.is_installed
              ? 'This game is not installed'
              : game.launch_action.kind === 'unsupported' ? game.launch_action.reason : undefined}
          className="flex shrink-0 items-center gap-2 rounded-lg bg-cyan-400 px-4 py-2 text-sm font-bold text-neutral-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {game.is_installed && <Play className="h-4 w-4 fill-current" />}
          {launching ? 'Opening' : game.is_installed ? 'Play' : 'Not installed'}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-800/80 px-4 py-2.5">
        <button type="button" onClick={onProfile} className="text-xs font-medium text-emerald-300 hover:underline">Game details</button>
        {tauriBridge.isDesktop && (
          <button type="button" onClick={() => setEditingCover(!editingCover)} className="text-xs text-neutral-400 hover:text-white hover:underline">
            {editingCover ? 'Close cover' : 'Edit cover'}
          </button>
        )}
      </div>
      {tauriBridge.isDesktop && editingCover && (
        <form onSubmit={saveCover} className="space-y-2 border-t border-neutral-800/80 px-4 pb-3 pt-2.5">
          <input aria-label="HTTPS cover image URL" type="url" required value={coverUrl} onChange={e => setCoverUrl(e.target.value)}
            placeholder="https://…" className="gcc-control text-xs" />
          <button className="gcc-btn py-1.5 text-xs">Save cover</button>
          {coverError && <p role="alert" className="gcc-alert gcc-alert-err">{coverError}</p>}
        </form>
      )}
    </article>
  );
}

export const LibraryPage: React.FC = () => {
  const { games, sessions, isLoading, libraryError, providerErrors, loadGames, refreshGames, launchCurrentGame, setFavorite, setSelectedGame, setActiveTab } = useGameStore();
  function openProfile(game: Game) { setSelectedGame(game); setActiveTab('profiles'); }
  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState<Platform | 'All'>('All');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [launching, setLaunching] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const [sort, setSort] = useState<LibrarySort>('az');
  const [installation, setInstallation] = useState<'all' | 'installed' | 'uninstalled'>('all');
  const [genre, setGenre] = useState('All');
  const [collections, setCollections] = useState<GameCollection[]>([]);
  const [collectionId, setCollectionId] = useState<number | null>(null);
  const [managingCollections, setManagingCollections] = useState(false);
  const [collectionError, setCollectionError] = useState('');
  const [heroicStatus, setHeroicStatus] = useState<HeroicLauncherStatus | null>(null);
  const [heroicBusy, setHeroicBusy] = useState(false);
  const [heroicMessage, setHeroicMessage] = useState('');
  const [importing, setImporting] = useState(false);
  const [metadataBusy, setMetadataBusy] = useState(false);
  const [metadataMessage, setMetadataMessage] = useState('');

  const loadCollections = useCallback(async () => {
    try {
      const next = await invoke<GameCollection[]>('list_game_collections');
      setCollections(next); setCollectionError('');
      setCollectionId(current => current !== null && !next.some(c => c.id === current) ? null : current);
    } catch (error) { setCollectionError(String(error)); throw error; }
  }, []);
  useEffect(() => {
    if (tauriBridge.isDesktop) void loadCollections().catch(() => {});
  }, [loadCollections]);

  const hasGames = games.length > 0;
  useEffect(() => {
    if (!tauriBridge.isDesktop || !hasGames) return;
    let active = true;
    setMetadataBusy(true);
    void ensureAutomaticMetadata().then(result => {
      if (active && result.error) setMetadataMessage(`Metadata refresh incomplete: ${result.error}`);
    }).catch(error => { if (active) setMetadataMessage(String(error)); })
      .finally(() => { if (active) setMetadataBusy(false); });
    return () => { active = false; };
  }, [hasGames]);

  async function retryMetadata() {
    setMetadataBusy(true);
    setMetadataMessage('');
    try {
      const result = await refreshMetadata();
      await loadGames();
      setMetadataMessage(result.error ? `Metadata refresh incomplete: ${result.error}`
        : `Updated ${result.updated} Steam records and ${result.artwork_updated} artwork records.`);
    } catch (error) { setMetadataMessage(String(error)); }
    finally { setMetadataBusy(false); }
  }

  useEffect(() => {
    if (tauriBridge.isDesktop) {
      void tauriBridge.getHeroicStatus().then(setHeroicStatus)
        .catch(() => setHeroicStatus({ available: false, installation: null }));
    }
  }, []);

  const unverifiedSteamEntries = games.filter(isUnverifiedSteamConfigEntry);
  const genres = useMemo(() => [...new Set(games.flatMap(g => g.metadata?.genres ?? []))].sort(), [games]);
  const collectionIds = collectionId === null ? null : collections.find(c => c.id === collectionId)?.game_ids ?? [];
  const visible = useMemo(() => filterGames(
    games.filter(game => !isUnverifiedSteamConfigEntry(game)),
    { platform, favoritesOnly, query, sort, installation, genre, collectionIds, sessions },
  ), [games, platform, favoritesOnly, query, sort, installation, genre, collectionIds, sessions]);
  const installedVisible = visible.filter(game => game.is_installed);
  const notInstalledVisible = visible.filter(game => !game.is_installed);

  async function openHeroic() {
    setHeroicBusy(true);
    setHeroicMessage('');
    try {
      await tauriBridge.openHeroicLauncher();
      setHeroicMessage('Heroic opened.');
    } catch (error) {
      setHeroicMessage(String(error));
    } finally {
      setHeroicBusy(false);
    }
  }

  async function toggleFavorite(game: Game) {
    try {
      await setFavorite(game, !game.is_favorite);
    } catch (error) {
      setNotice({ text: `Could not save favorite: ${String(error)}`, error: true });
    }
  }

  async function launch(game: Game) {
    setLaunching(game.id);
    setNotice(null);
    try {
      const result = await launchCurrentGame(game.id);
      setNotice({ text: describeLaunchOutcome(result), error: result.status === 'failed' });
    } catch (error) {
      setNotice({ text: String(error), error: true });
    } finally {
      setLaunching(null);
    }
  }

  async function importGame() {
    setImporting(true);
    setNotice(null);
    try {
      const path = await tauriBridge.chooseManualGameExecutable();
      if (!path) return;
      const imported = await tauriBridge.importManualGame(path);
      await loadGames();
      setNotice({ text: `Added ${imported.title} to your library.`, error: false });
    } catch (error) {
      setNotice({ text: `Could not import game: ${String(error)}`, error: true });
    } finally {
      setImporting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 p-5 md:p-8">
      <header className="gcc-library-hero relative overflow-hidden rounded-2xl border border-cyan-900/60 p-6 md:p-8">
        <div className="pointer-events-none absolute -right-8 -top-12 text-cyan-400/10">
          <Gamepad2 className="h-48 w-48" />
        </div>
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
          <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-cyan-300">
            <Library className="h-4 w-4" /> Game center
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-white md:text-4xl">Game Launcher</h1>
          <p className="mt-2 max-w-lg text-sm text-neutral-300">Browse and launch your installed games from Steam, Epic and Heroic in one library.</p>
          </div>
          <div className="flex flex-col items-start gap-1.5">
            {tauriBridge.isDesktop && <button type="button" onClick={() => void openHeroic()} disabled={!heroicStatus?.available || heroicBusy}
              title={heroicStatus?.installation ?? 'Heroic was not detected'}
              className="gcc-button gcc-button-secondary disabled:cursor-not-allowed disabled:opacity-50">
              {heroicBusy ? 'Opening Heroic…' : heroicStatus?.available ? 'Open Heroic' : 'Heroic not detected'}
            </button>}
            {heroicMessage && <span role="status" className="max-w-56 text-xs text-neutral-300">{heroicMessage}</span>}
          </div>
        </div>
      </header>

      {!tauriBridge.isDesktop && <p className="rounded-lg border border-amber-800/60 bg-amber-950/30 p-3 text-sm text-amber-200">Browser preview · Game discovery, import, and launch use the desktop app.</p>}
      {libraryError && <p role="alert" className="rounded-lg border border-red-800 bg-red-950/40 p-3 text-sm text-red-200">Library scan failed: {libraryError}</p>}
      {providerErrors.map(error => <p key={error.provider} role="status" className="rounded-lg border border-amber-800/60 bg-amber-950/30 p-3 text-sm text-amber-200">{error.provider} scan failed: {error.message}</p>)}
      {unverifiedSteamEntries.length > 0 && <p role="status" className="rounded-lg border border-amber-800/60 bg-amber-950/30 p-3 text-sm text-amber-200">
        Hidden {unverifiedSteamEntries.length} Steam app IDs from local settings because GCC cannot confirm their game titles or ownership.
      </p>}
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
          <button onClick={() => void refreshGames().then(() => { if (tauriBridge.isDesktop) void refreshMetadata().then(() => loadGames()).catch(error => setMetadataMessage(String(error))); })} disabled={isLoading} className="flex items-center gap-2 rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2.5 text-sm font-semibold text-neutral-300 hover:text-white disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} /> Rescan
          </button>
          {tauriBridge.isDesktop && <button onClick={() => void retryMetadata()} disabled={metadataBusy}
            className="rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2.5 text-sm text-neutral-300 disabled:opacity-50">
            {metadataBusy ? 'Updating details…' : 'Update details'}
          </button>}
          <button onClick={() => void importGame()} disabled={importing || !tauriBridge.isDesktop} title={!tauriBridge.isDesktop ? 'Manual import is available in the desktop app' : undefined}
            className="flex items-center gap-2 rounded-xl border border-cyan-800/70 bg-cyan-950/30 px-3 py-2.5 text-sm font-semibold text-cyan-200 hover:bg-cyan-900/40 disabled:cursor-not-allowed disabled:opacity-50">
            <FilePlus2 className="h-4 w-4" /> {importing ? 'Importing…' : 'Add game'}
          </button>
        </div>
        {metadataMessage && <p role="status" className="text-sm text-amber-300">{metadataMessage}</p>}
        {collectionError && <p role="alert" className="text-sm text-amber-300">Collections unavailable · {collectionError}</p>}
        {managingCollections && <CollectionManager games={games} collections={collections} onChanged={loadCollections}
          onClose={() => setManagingCollections(false)} />}
        <div className="flex flex-wrap gap-3">
          <select aria-label="Collection" value={collectionId ?? ''} onChange={e => setCollectionId(e.target.value ? Number(e.target.value) : null)}
            className="rounded-lg border border-neutral-800 bg-neutral-900 p-2 text-sm text-neutral-300">
            <option value="">All collections</option>
            {collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {tauriBridge.isDesktop && <button onClick={() => setManagingCollections(!managingCollections)}
            className="rounded-lg border border-neutral-800 px-3 py-2 text-sm text-neutral-300">Manage collections</button>}
          <select aria-label="Installation status" value={installation} onChange={e => setInstallation(e.target.value as typeof installation)}
            className="rounded-lg border border-neutral-800 bg-neutral-900 p-2 text-sm text-neutral-300">
            <option value="all">All installation states</option><option value="installed">Installed</option><option value="uninstalled">Not installed</option>
          </select>
          <select aria-label="Genre" value={genre} onChange={e => setGenre(e.target.value)}
            className="rounded-lg border border-neutral-800 bg-neutral-900 p-2 text-sm text-neutral-300">
            <option value="All">All genres</option>{genres.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" aria-label="Filter by store">
            {(['All', ...platforms.filter(p => games.some(game => game.platform === p || (p === 'Heroic' && game.launcher === 'Heroic')) || platform === p)] as const).map(p => (
              <button key={p} aria-pressed={platform === p} onClick={() => setPlatform(p)}
                className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${platform === p ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300' : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:text-white'}`}>
                {p === 'All' ? 'All stores' : platformLabel(p)}
              </button>
            ))}
          </div>
          <select aria-label="Sort games" value={sort} onChange={event => setSort(event.target.value as LibrarySort)}
            className="rounded-lg border border-neutral-800 bg-neutral-900 px-3 py-1.5 text-xs text-neutral-300">
            <option value="az">Title A–Z</option><option value="za">Title Z–A</option>
            <option value="recent">Recently played</option><option value="playtime">Most played</option>
          </select>
        </div>
      </section>
      {isLoading && games.length === 0 ? <p className="text-neutral-400">Scanning installed games…</p> : null}
      {installedVisible.length > 0 && <section aria-label="Installed games" className="space-y-4">
        <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
          <h2 className="text-lg font-bold text-white">Installed games</h2>
          <span className="text-sm text-neutral-400">{installedVisible.length} {installedVisible.length === 1 ? 'game' : 'games'}</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {installedVisible.map(game => <GameCard key={game.id} game={game} favorite={game.is_favorite} onCoverSaved={loadGames} onProfile={() => openProfile(game)}
            launching={launching === game.id} onFavorite={() => void toggleFavorite(game)} onLaunch={() => void launch(game)} />)}
        </div>
      </section>}
      {notInstalledVisible.length > 0 && <section aria-label="Not installed games" className="space-y-4">
        <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
          <h2 className="text-lg font-bold text-white">Owned, not installed</h2>
          <span className="text-sm text-neutral-400">{notInstalledVisible.length} {notInstalledVisible.length === 1 ? 'game' : 'games'}</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {notInstalledVisible.map(game => <GameCard key={game.id} game={game} favorite={game.is_favorite} onCoverSaved={loadGames} onProfile={() => openProfile(game)}
            launching={launching === game.id} onFavorite={() => void toggleFavorite(game)} onLaunch={() => void launch(game)} />)}
        </div>
      </section>}
      {!isLoading && visible.length === 0 && (
        <div className="rounded-2xl border border-dashed border-neutral-700 p-8 text-center">
          <Gamepad2 className="mx-auto mb-3 h-8 w-8 text-neutral-500" />
          <h3 className="font-semibold text-white">{games.length ? 'No matching games' : 'No installed games found'}</h3>
          <p className="mt-2 text-sm text-neutral-400">{games.length ? 'Try another search or store filter.' : 'Install a game with Steam, Epic or Heroic, then rescan.'}</p>
          {games.length > 0 && <button onClick={() => { setQuery(''); setPlatform('All'); setFavoritesOnly(false); setInstallation('all'); setGenre('All'); setCollectionId(null); }} className="mt-4 text-sm font-semibold text-cyan-300">Clear filters</button>}
        </div>
      )}
      {sessions.length > 0 && (
        <section aria-labelledby="session-history-heading" className="space-y-3">
          <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
            <h2 id="session-history-heading" className="text-lg font-bold text-white">Recent sessions</h2>
            <span className="text-xs text-neutral-500">Direct process sessions record playtime. Store handoffs are not counted as playtime.</span>
          </div>
          <div className="divide-y divide-neutral-800 rounded-xl border border-neutral-800 bg-neutral-900/60">
            {sessions.slice(0, 8).map(session => {
              const game = games.find(item => item.id === session.game_id);
              const seconds = session.playtime_seconds;
              const duration = seconds >= 3600
                ? `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
                : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
              const verification = typeof session.details === 'object' && session.details !== null
                ? (session.details as Record<string, unknown>).verification
                : undefined;
              const statusLabel = session.status === 'client_handoff' && verification === 'unverified'
                ? 'unverified handoff'
                : session.status.replace('_', ' ');
              return (
                <div key={session.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <div><p className="font-semibold text-neutral-100">{game?.title ?? 'Game'}</p><p className="text-xs text-neutral-500">{new Date(Number(session.started_at) * 1000).toLocaleString()}</p></div>
                  <div className="text-right"><p className="capitalize text-neutral-200">{statusLabel}</p><p className="text-xs text-neutral-500">{duration}{session.process_pid ? ` · PID ${session.process_pid}` : ''}</p></div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
