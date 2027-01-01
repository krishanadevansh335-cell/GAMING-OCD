import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { FilePlus2, Gamepad2, Heart, Library, Play, RefreshCw, Search, X } from 'lucide-react';
import { useGameStore } from '../../stores/useGameStore';
import { tauriBridge } from '../../services/tauriBridge';
import { Game, GameCollection, Platform } from '../../types/game';
import { HeroicLauncherStatus } from '../../services/tauriBridge';
import { describeLaunchOutcome, filterGames, sessionStatusLabel } from '../../services/libraryModel.mjs';
import { PanelState } from '../../components/PanelState';
import { GameCardSkeleton } from '../../components/Skeleton';
import type { LibrarySort } from '../../services/libraryModel.mjs';
import { CollectionManager } from './CollectionManager';
import { DuplicateManager } from './DuplicateManager';
import { GameHealthPanel } from './GameHealthPanel';
import { Artwork } from '../../components/Artwork';
import { forgetCustomCover, gameCoverUrl, rememberCustomCover } from '../../services/artwork';
import { ensureAutomaticMetadata, refreshMetadata } from '../../services/metadataRefresh';
import { displayFontForGame } from '../../services/adaptiveTypography';
import { useAppearanceStore } from '../../stores/useAppearanceStore';
import { CompatibilityPage } from '../Compatibility/CompatibilityPage';
import { useDialogs } from '../../components/dialogs/DialogProvider';
import { BlurFade, BorderBeam, ShimmerButton, SpotlightCard } from '../../components/motion';
import './LibraryPage.css';

const platforms: Platform[] = ['Steam', 'Epic', 'Gog', 'Heroic', 'Ubisoft', 'BattleNet', 'Ea', 'Riot', 'Xbox', 'Amazon', 'Itch', 'Manual'];
const platformLabel = (platform: Platform) => platform === 'Gog' ? 'GOG' : platform === 'BattleNet' ? 'Battle.net' : platform === 'Ubisoft' ? 'Ubisoft Connect' : platform === 'Ea' ? 'EA App' : platform === 'Riot' ? 'Riot Games' : platform === 'Xbox' ? 'Xbox / PC Game Pass' : platform === 'Amazon' ? 'Amazon Games' : platform === 'Itch' ? 'itch.io' : platform;
const isUnverifiedSteamConfigEntry = (game: Game) =>
  game.platform === 'Steam'
  && !game.is_installed
  && game.title.startsWith('Steam App ')
  && game.launch_action.kind === 'unsupported';

function GameCard({ game, favorite, launching, index = 0, onFavorite, onLaunch, onCoverSaved, onProfile }: {
  game: Game;
  favorite: boolean;
  launching: boolean;
  index?: number;
  onFavorite: () => void;
  onLaunch: () => void;
  onCoverSaved?: () => Promise<void>;
  onProfile: () => void;
}) {
  const typography = useAppearanceStore(s => s.typography);
  const [editingArtwork, setEditingArtwork] = useState(false);
  const [artKind, setArtKind] = useState<'cover' | 'background'>('cover');
  const [artUrl, setArtUrl] = useState('');
  const [artFile, setArtFile] = useState<File | null>(null);
  const [artError, setArtError] = useState('');
  const [artBusy, setArtBusy] = useState(false);
  const art = gameCoverUrl(game);
  const launchUnavailable = !game.is_installed || game.launch_action.kind === 'unsupported';
  async function saveArtwork(event: React.FormEvent, reset = false) {
    event.preventDefault();
    setArtBusy(true);
    try {
      setArtError('');
      let reference: string | null = reset ? null : artUrl.trim();
      if (!reset && artFile) {
        if (artFile.size > 5 * 1024 * 1024) throw new Error('Choose an image under 5 MiB.');
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
          reader.onerror = () => reject(new Error('Could not read the image.'));
          reader.readAsDataURL(artFile);
        });
        reference = await invoke<string>('import_game_artwork', { id: game.id, kind: artKind, data });
      } else {
        await invoke('set_game_artwork', { id: game.id, kind: artKind, reference });
      }
      if (artKind === 'cover') {
        if (reference) rememberCustomCover(game.id, reference);
        else forgetCustomCover(game.id);
      }
      setEditingArtwork(false);
      setArtFile(null);
      setArtUrl('');
      await onCoverSaved?.();
    } catch (e) { setArtError(String(e)); }
    finally { setArtBusy(false); }
  }
  return (
    <SpotlightCard
      as="article"
      className={`gcc-lib-card group${game.is_installed ? ' is-installed' : ' is-uninstalled'}`}
      spotColor={game.is_installed ? 'rgba(255, 118, 134, 0.24)' : 'rgba(255, 224, 218, 0.14)'}
      spotSize={300}
      style={{ '--card-index': Math.min(index, 10) } as React.CSSProperties}
    >
      <div className="gcc-lib-card-art relative flex aspect-[16/9] items-center justify-center overflow-hidden bg-gradient-to-br from-[#3a1622] via-[#1c0c12] to-[#2e1019]">
        <Gamepad2 aria-hidden="true" className="h-12 w-12 text-[#f3dfc5]/20" />
        {art && (
          <Artwork src={art} className="absolute inset-0 h-full w-full object-cover" />
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-black/20" />
        <div className="absolute bottom-3 left-3 flex items-center gap-1.5">
          <span className="rounded-full border border-white/20 bg-black/58 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md">
            {game.launcher === 'Heroic' ? `Heroic · ${platformLabel(game.platform)}` : platformLabel(game.platform)}
          </span>
          {game.is_installed && (
            <span className="gcc-lib-ready-badge">
              <i aria-hidden="true" /> Ready
            </span>
          )}
        </div>
        {game.is_installed && !launchUnavailable && (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={onLaunch}
            className="gcc-lib-art-play"
          >
            <Play className="h-5 w-5 fill-current" />
          </button>
        )}
        <button
          aria-label={favorite ? `Remove ${game.title} from favorites` : `Add ${game.title} to favorites`}
          aria-pressed={favorite}
          onClick={onFavorite}
          className={`gcc-lib-fav absolute right-3 top-3 rounded-full border border-white/20 bg-black/55 p-2 backdrop-blur-md ${favorite ? 'is-fav text-rose-400' : 'text-neutral-200'}`}
        >
          <Heart className={`h-4 w-4 ${favorite ? 'fill-current' : ''}`} />
        </button>
      </div>
      <div className="flex items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <h3 className="gcc-game-display truncate text-base font-bold text-[#fff8f0]" style={{ fontFamily: displayFontForGame(game, typography) }} title={game.title}>{game.title}</h3>
          <p className="mt-1 text-xs text-[#cbb4a6]">{game.is_installed ? 'Installed' : 'Install not detected'} · {platformLabel(game.platform)}{game.launcher === 'Heroic' ? ' via Heroic' : ''}</p>
        </div>
        <ShimmerButton
          onClick={onLaunch}
          disabled={launching || !tauriBridge.isDesktop || launchUnavailable}
          title={!tauriBridge.isDesktop
            ? 'Launch is available in the desktop app'
            : !game.is_installed
              ? 'This game is not installed'
              : game.launch_action.kind === 'unsupported' ? game.launch_action.reason : undefined}
          className="gcc-lib-play shrink-0"
        >
          {game.is_installed && <Play className="h-4 w-4 fill-current" />}
          <span>{launching ? 'Opening' : game.is_installed ? 'Play' : 'Not installed'}</span>
        </ShimmerButton>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 px-4 py-2.5">
        <button type="button" onClick={onProfile} className="text-xs font-semibold text-[#f3dfc5] transition hover:text-[#ff7888]">Game details →</button>
        {tauriBridge.isDesktop && (
          <button type="button" onClick={() => setEditingArtwork(!editingArtwork)} className="text-xs text-[#bfa79a] transition hover:text-white">
            {editingArtwork ? 'Close artwork' : 'Edit artwork'}
          </button>
        )}
      </div>
      {tauriBridge.isDesktop && editingArtwork && (
        <form onSubmit={event => void saveArtwork(event)} className="space-y-2 border-t border-white/10 px-4 pb-3 pt-2.5">
          <select aria-label="Artwork type" className="gcc-control text-xs" value={artKind}
            onChange={e => { setArtKind(e.target.value as typeof artKind); setArtFile(null); setArtUrl(''); setArtError(''); }}>
            <option value="cover">Cover</option><option value="background">Background</option>
          </select>
          <input aria-label="Store artwork HTTPS URL" type="url" value={artUrl} disabled={!!artFile}
            onChange={e => setArtUrl(e.target.value)} placeholder="Supported store image URL" className="gcc-control text-xs" />
          <label className="block text-xs text-neutral-400">Or choose a local image (up to 5 MiB)
            <input type="file" accept="image/png,image/jpeg,image/gif,image/webp" className="mt-1 block w-full text-xs"
              onChange={e => setArtFile(e.target.files?.[0] ?? null)} />
          </label>
          <div className="flex gap-2">
            <button disabled={artBusy || (!artFile && !artUrl.trim())} className="gcc-btn py-1.5 text-xs">Save artwork</button>
            <button type="button" disabled={artBusy} onClick={event => void saveArtwork(event, true)} className="gcc-btn py-1.5 text-xs">Reset to default</button>
          </div>
          {artError && <p role="alert" className="gcc-alert gcc-alert-err">{artError}</p>}
        </form>
      )}
    </SpotlightCard>
  );
}

export const LibraryPage: React.FC = () => {
  const dialogs = useDialogs();
  const activeTab = useGameStore(s => s.activeTab);
  useEffect(() => {
    if (activeTab === 'compatibility') document.getElementById('library-compatibility')?.scrollIntoView({ block: 'start' });
  }, [activeTab]);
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
  const [managingDuplicates, setManagingDuplicates] = useState(false);
  const [showHealth, setShowHealth] = useState(false);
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

  async function configureItch() {
    try {
      const current = await invoke<string>('get_itch_install_root');
      const path = await dialogs.prompt('itch.io install folder — enter the folder containing your games, or clear to use the default.', current);
      if (path === null) return;
      await invoke('set_itch_install_root', { path });
      await refreshGames();
      setNotice({ text: 'itch.io folder saved. Library rescan requested.', error: false });
    } catch (error) {
      setNotice({ text: `Could not configure itch.io: ${String(error)}`, error: true });
    }
  }

  return (
    <div className="gcc-lib-page mx-auto w-full max-w-[1600px] space-y-6 p-5 md:p-8">
      <BlurFade>
      <BorderBeam duration={12} colorFrom="#ff4d6d" colorTo="#ffd166" opacity={0.62} className="rounded-2xl">
      <header className="gcc-lib-hero relative overflow-hidden rounded-2xl p-6 md:p-8">
        <div className="pointer-events-none absolute -right-8 -top-12 text-[#ff5468]/10">
          <Gamepad2 className="h-48 w-48" />
        </div>
        <div className="relative flex flex-wrap items-end justify-between gap-4">
          <div>
          <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#ff8a96]">
            <Library className="h-4 w-4" /> Game center
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight text-[#fff8f0] md:text-4xl">Game Launcher</h1>
          <p className="mt-2 max-w-lg text-sm text-[#d6c0b2]">Browse and launch your installed games from Steam, Epic and Heroic in one library.</p>
          </div>
          <div className="flex flex-col items-start gap-1.5">
            {tauriBridge.isDesktop && <button type="button" className="gcc-button gcc-button-secondary" onClick={() => void configureItch()}>Configure itch.io folder</button>}
            {tauriBridge.isDesktop && <button type="button" onClick={() => void openHeroic()} disabled={!heroicStatus?.available || heroicBusy}
              title={heroicStatus?.installation ?? 'Heroic was not detected'}
              className="gcc-button gcc-button-secondary disabled:cursor-not-allowed disabled:opacity-50">
              {heroicBusy ? 'Opening Heroic…' : heroicStatus?.available ? 'Open Heroic' : 'Heroic not detected'}
            </button>}
            {heroicMessage && <span role="status" className="max-w-56 text-xs text-neutral-300">{heroicMessage}</span>}
          </div>
        </div>
      </header>
      </BorderBeam>
      </BlurFade>

      {!tauriBridge.isDesktop && <p className="rounded-lg border border-amber-800/60 bg-amber-950/30 p-3 text-sm text-amber-200">Browser preview · Game discovery, import, and launch use the desktop app.</p>}
      {libraryError && <p role="alert" className="rounded-lg border border-red-800 bg-red-950/40 p-3 text-sm text-red-200">Library scan failed: {libraryError}</p>}
      {providerErrors.map(error => <p key={error.provider} role="status" className="rounded-lg border border-amber-800/60 bg-amber-950/30 p-3 text-sm text-amber-200">{error.provider} scan failed: {error.message}</p>)}
      {unverifiedSteamEntries.length > 0 && <p role="status" className="rounded-lg border border-amber-800/60 bg-amber-950/30 p-3 text-sm text-amber-200">
        Hidden {unverifiedSteamEntries.length} Steam app IDs from local settings because Onyx cannot confirm their game titles or ownership.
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
              className="gcc-lib-control w-full py-2.5 pl-10 pr-3 text-sm placeholder:text-[#b89f92]" />
          </label>
          <button onClick={() => setFavoritesOnly(!favoritesOnly)} aria-pressed={favoritesOnly}
            className={`gcc-lib-pill flex items-center gap-2 px-3.5 py-2.5 text-sm ${favoritesOnly ? 'is-active' : ''}`}>
            <Heart className="h-4 w-4" /> Favorites
          </button>
          <button onClick={() => void refreshGames().then(() => { if (tauriBridge.isDesktop) void refreshMetadata().then(() => loadGames()).catch(error => setMetadataMessage(String(error))); })} disabled={isLoading} className="gcc-lib-control flex items-center gap-2 px-3.5 py-2.5 text-sm font-semibold hover:text-white disabled:opacity-50">
            <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} /> Rescan
          </button>
          {tauriBridge.isDesktop && <button onClick={() => void retryMetadata()} disabled={metadataBusy}
            className="gcc-lib-control px-3.5 py-2.5 text-sm disabled:opacity-50">
            {metadataBusy ? 'Updating details…' : 'Update details'}
          </button>}
          <button onClick={() => void importGame()} disabled={importing || !tauriBridge.isDesktop} title={!tauriBridge.isDesktop ? 'Manual import is available in the desktop app' : undefined}
            className="gcc-lib-play disabled:cursor-not-allowed disabled:opacity-50">
            <FilePlus2 className="h-4 w-4" /> {importing ? 'Importing…' : 'Add game'}
          </button>
        </div>
        {metadataMessage && <p role="status" className="text-sm text-amber-300">{metadataMessage}</p>}
        {collectionError && <p role="alert" className="text-sm text-amber-300">Collections unavailable · {collectionError}</p>}
        {managingCollections && <CollectionManager games={games} collections={collections} onChanged={loadCollections}
          onClose={() => setManagingCollections(false)} />}
        {managingDuplicates && <DuplicateManager games={games} onChanged={loadGames} />}
        {showHealth && tauriBridge.isDesktop && <GameHealthPanel onChanged={loadGames} onRescan={async () => {
          await refreshGames();
          const error = useGameStore.getState().libraryError;
          if (error) throw new Error(error);
        }} />}
        <div className="flex flex-wrap gap-3">
          <select aria-label="Collection" value={collectionId ?? ''} onChange={e => setCollectionId(e.target.value ? Number(e.target.value) : null)}
            className="gcc-lib-control p-2 text-sm">
            <option value="">All collections</option>
            {collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          {tauriBridge.isDesktop && <button onClick={() => setManagingCollections(!managingCollections)}
            className="gcc-lib-control px-3 py-2 text-sm">Manage collections</button>}
          {tauriBridge.isDesktop && <button onClick={() => setManagingDuplicates(!managingDuplicates)}
            aria-expanded={managingDuplicates} className="gcc-lib-control px-3 py-2 text-sm">Manage duplicates</button>}
          {tauriBridge.isDesktop && <button onClick={() => setShowHealth(!showHealth)} aria-expanded={showHealth}
            className="gcc-lib-control px-3 py-2 text-sm">Game health</button>}
          <select aria-label="Installation status" value={installation} onChange={e => setInstallation(e.target.value as typeof installation)}
            className="gcc-lib-control p-2 text-sm">
            <option value="all">All installation states</option><option value="installed">Installed</option><option value="uninstalled">Not installed</option>
          </select>
          <select aria-label="Genre" value={genre} onChange={e => setGenre(e.target.value)}
            className="gcc-lib-control p-2 text-sm">
            <option value="All">All genres</option>{genres.map(g => <option key={g} value={g}>{g}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2" aria-label="Filter by store">
            {(['All', ...platforms.filter(p => games.some(game => game.platform === p || (p === 'Heroic' && game.launcher === 'Heroic')) || platform === p)] as const).map(p => (
              <button key={p} aria-pressed={platform === p} onClick={() => setPlatform(p)}
                className={`gcc-lib-pill ${platform === p ? 'is-active' : ''}`}>
                {p === 'All' ? 'All stores' : platformLabel(p)}
              </button>
            ))}
          </div>
          <select aria-label="Sort games" value={sort} onChange={event => setSort(event.target.value as LibrarySort)}
            className="gcc-lib-control px-3 py-1.5 text-xs">
            <option value="az">Title A–Z</option><option value="za">Title Z–A</option>
            <option value="recent">Recently played</option><option value="playtime">Most played</option>
          </select>
        </div>
      </section>
      {isLoading && games.length === 0 && <section role="status" aria-label="Scanning installed games">
        <span className="sr-only">Scanning installed games…</span>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => <GameCardSkeleton key={index} />)}
        </div>
      </section>}
      {installedVisible.length > 0 && <section aria-label="Installed games" className="space-y-4">
        <div className="gcc-lib-section-head">
          <div className="flex items-center gap-2.5">
            <span className="gcc-lib-section-dot" aria-hidden="true" />
            <h2 className="text-lg font-extrabold tracking-tight text-[#fff8f0]">Installed games</h2>
            <span className="gcc-lib-count-pill">{installedVisible.length}</span>
          </div>
          <span className="text-xs font-medium text-[#cbb4a6]">Ready to launch</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {installedVisible.map((game, index) => <GameCard key={game.id} index={index} game={game} favorite={game.is_favorite} onCoverSaved={loadGames} onProfile={() => openProfile(game)}
            launching={launching === game.id} onFavorite={() => void toggleFavorite(game)} onLaunch={() => void launch(game)} />)}
        </div>
      </section>}
      {notInstalledVisible.length > 0 && <section aria-label="Not installed games" className="space-y-4">
        <div className="gcc-lib-section-head is-muted">
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-bold text-[#f3e4df]">Owned, not installed</h2>
            <span className="gcc-lib-count-pill">{notInstalledVisible.length}</span>
          </div>
          <span className="text-xs text-[#bfa79a]">Install from storefront</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {notInstalledVisible.map((game, index) => <GameCard key={game.id} index={index} game={game} favorite={game.is_favorite} onCoverSaved={loadGames} onProfile={() => openProfile(game)}
            launching={launching === game.id} onFavorite={() => void toggleFavorite(game)} onLaunch={() => void launch(game)} />)}
        </div>
      </section>}
      {!isLoading && visible.length === 0 && (
        <PanelState icon={Gamepad2} title={games.length ? 'No matching games' : 'No games found'}
          description={games.length ? 'Try another search or clear your filters to see the full library.' : 'Install a game with Steam, Epic or Heroic, then rescan your library.'}
          action={games.length
            ? <button className="gcc-btn" onClick={() => { setQuery(''); setPlatform('All'); setFavoritesOnly(false); setInstallation('all'); setGenre('All'); setCollectionId(null); }}>Clear filters</button>
            : <button className="gcc-btn gcc-btn-primary" onClick={() => void refreshGames()}><RefreshCw size={15} /> Rescan library</button>} />
      )}
      <div id="library-compatibility">
        <CompatibilityPage embedded />
      </div>
      {sessions.length > 0 && (
        <section aria-labelledby="session-history-heading" className="space-y-3">
          <div className="flex items-center justify-between border-b border-neutral-800 pb-3">
            <h2 id="session-history-heading" className="text-lg font-bold text-white">Recent sessions</h2>
            <span className="text-xs text-neutral-500">Direct process sessions record playtime. Store handoffs are not counted as playtime.</span>
          </div>
          <div className="gcc-lib-session-box divide-y divide-white/10">
            {sessions.slice(0, 8).map(session => {
              const game = games.find(item => item.id === session.game_id);
              const seconds = session.playtime_seconds;
              const duration = seconds >= 3600
                ? `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
                : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
              const statusLabel = sessionStatusLabel(session);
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
