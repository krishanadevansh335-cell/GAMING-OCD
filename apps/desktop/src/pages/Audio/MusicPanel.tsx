import React, { useEffect, useMemo, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  Disc3,
  FolderPlus,
  Heart,
  KeyRound,
  ListMusic,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
} from 'lucide-react';
import { MusicPlayer } from '../../components/music/MusicPlayer';
import { OnlineMusicBrowser } from './OnlineMusicBrowser';
import { readGameMusicRules, saveGameMusicRules } from '../../components/music/GameMusicAutomation';
import { gamingMusicModeEnabled, setGamingMusicMode, voiceDuckingEnabled, setVoiceDucking, readMusicSession } from '../../components/music/musicSession';
import { useGameStore } from '../../stores/useGameStore';
import {
  musicService,
  type MusicFolderRecord,
  type MusicActivity,
  type MusicPlaylistRecord,
  type MusicProviderInfo,
  type MusicTrack,
  type NavidromeTestResult,
  type RemotePlaylistSummary,
} from '../../services/musicService';
import { useMusicStore } from '../../stores/useMusicStore';
import { duplicateMusicCandidates } from '../../services/musicLibraryModel';
import { musicControllerEnabled, setMusicControllerEnabled } from '../../components/music/musicController';
import { ExternalMediaPanel } from '../../components/music/ExternalMediaPanel';


function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const MusicPanel: React.FC = () => {
  const store = useMusicStore();
  const [providerTab, setProviderTab] = useState<'local' | 'navidrome' | 'spotify'>('local');
  const [searchQuery, setSearchQuery] = useState('');
  const [localTracks, setLocalTracks] = useState<MusicTrack[]>([]);
  const [navidromeTracks, setNavidromeTracks] = useState<MusicTrack[]>([]);
  const [folders, setFolders] = useState<MusicFolderRecord[]>([]);
  const [newFolder, setNewFolder] = useState('');
  const [playlists, setPlaylists] = useState<MusicPlaylistRecord[]>([]);
  const [remotePlaylists, setRemotePlaylists] = useState<RemotePlaylistSummary[]>([]);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [playlistText, setPlaylistText] = useState('');
  const [importName, setImportName] = useState('');
  const [playlistIoOpen, setPlaylistIoOpen] = useState(false);
  const [serverUrl, setServerUrl] = useState('http://127.0.0.1:4533');
  const [username, setUsername] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [hasApiKey, setHasApiKey] = useState(false);
  const [testResult, setTestResult] = useState<NavidromeTestResult | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [activity, setActivity] = useState<MusicActivity[]>([]);
  const [activityView, setActivityView] = useState<'recent' | 'favorites' | 'most'>('recent');
  const games = useGameStore(state => state.games);
  const [gameRuleId, setGameRuleId] = useState('');
  const [rules, setRules] = useState(readGameMusicRules);
  const [outputs, setOutputs] = useState<string[]>([]);
  const [providers, setProviders] = useState<MusicProviderInfo[]>([]);
  const [gamingMode, setGamingMode] = useState(gamingMusicModeEnabled);
  const [duckVoice, setDuckVoice] = useState(voiceDuckingEnabled);
  const [controllerShortcuts, setControllerShortcuts] = useState(musicControllerEnabled);
  const [lastSession] = useState(readMusicSession);
  const [musicOutput, setMusicOutput] = useState(() => {
    try { return localStorage.getItem('onyx.music.output') ?? ''; } catch { return ''; }
  });

  const currentTrack =
    store.currentIndex >= 0 && store.currentIndex < store.queue.length
      ? store.queue[store.currentIndex]
      : null;

  async function loadLocalState() {
    if (!isTauri()) return;
    try {
      const [f, t, p, cfg] = await Promise.all([
        musicService.listFolders(),
        musicService.listLocalTracks(),
        musicService.listPlaylists(),
        musicService.getNavidromeConfig(),
      ]);
      setFolders(f);
      setLocalTracks(t);
      setPlaylists(p);
      if (cfg.server_url) setServerUrl(cfg.server_url);
      if (cfg.username) setUsername(cfg.username);
      setHasApiKey(cfg.has_api_key);
    } catch (e) {
      setStatus(String(e));
    }
  }

  useEffect(() => {
    void loadLocalState();
    if (isTauri()) void musicService.providers().then(setProviders).catch(() => {});
  }, []);
  useEffect(() => {
    if (isTauri()) void musicService.activity().then(setActivity).catch(() => {});
  }, [currentTrack?.id, currentTrack?.provider]);

  async function toggleFavorite(track: MusicTrack) {
    const favorite = !activity.some(item => item.track.id === track.id && item.track.provider === track.provider && item.favorite);
    try {
      await musicService.recordActivity(track, false, favorite);
      setActivity(await musicService.activity());
    } catch (error) { setStatus(String(error)); }
  }

  function openLocalPlaylist(playlist: MusicPlaylistRecord) {
    const tracks = playlist.items.map(item => ({
      id: item.track_id, provider: item.provider, title: item.title, artist: item.artist,
      album: item.album, duration_ms: item.duration_ms, format: 'audio', cover_id: null,
    }));
    setLocalTracks(tracks);
    setStatus(`Opened ${playlist.name}.`);
  }

  async function runSearch(e?: React.FormEvent) {
    e?.preventDefault();
    if (!isTauri()) return;
    setBusy(true);
    setStatus('');
    try {
      const res = await musicService.search(searchQuery, providerTab === 'navidrome');
      setLocalTracks(res.local);
      if (providerTab === 'navidrome') {
        setNavidromeTracks(res.navidrome);
        if (res.navidrome_error) setStatus(res.navidrome_error);
      }
    } catch (err) {
      setStatus(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function addFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!newFolder.trim()) return;
    setBusy(true);
    setStatus('');
    try {
      await musicService.addFolder(newFolder.trim());
      setNewFolder('');
      await loadLocalState();
      setStatus('Folder added and indexed locally.');
    } catch (err) {
      setStatus(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function rescanFolders() {
    setBusy(true);
    setStatus('');
    try {
      const count = await musicService.scanFolders();
      await loadLocalState();
      setStatus(`Scanned ${count} local audio track${count === 1 ? '' : 's'}.`);
    } catch (err) {
      setStatus(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveNavidrome(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatus('');
    setTestResult(null);
    try {
      const cfg = await musicService.saveNavidromeConfig(serverUrl, username, apiKey);
      setApiKey('');
      setHasApiKey(cfg.has_api_key);
      setStatus('Navidrome configuration saved. Secret stored in OS credential manager.');
    } catch (err) {
      setStatus(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function testNavidrome() {
    setBusy(true);
    setStatus('');
    try {
      const res = await musicService.testNavidrome();
      setTestResult(res);
      if (res.ok) {
        const pls = await musicService.listNavidromePlaylists().catch(() => []);
        setRemotePlaylists(pls);
      }
    } catch (err) {
      setStatus(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function openRemotePlaylist(pl: RemotePlaylistSummary) {
    setBusy(true);
    setStatus('');
    try {
      const tracks = await musicService.getNavidromePlaylistTracks(pl.id);
      setNavidromeTracks(tracks);
      setStatus(`Loaded ${tracks.length} tracks from "${pl.name}".`);
    } catch (err) {
      setStatus(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function createPlaylist(e: React.FormEvent) {
    e.preventDefault();
    if (!newPlaylistName.trim()) return;
    try {
      await musicService.createPlaylist(newPlaylistName.trim(), 'local');
      setNewPlaylistName('');
      setPlaylists(await musicService.listPlaylists());
    } catch (err) {
      setStatus(String(err));
    }
  }

  const activeTracks = providerTab === 'navidrome' ? navidromeTracks : localTracks;
  const duplicateCandidates = useMemo(() => duplicateMusicCandidates(activeTracks), [activeTracks]);
  const visibleTracks = duplicatesOnly ? activeTracks.filter(t => duplicateCandidates.has(`${t.provider}:${t.id}`)) : activeTracks;

  return (
    <div className="space-y-4 pb-24">
      <section className="gcc-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-white">Listening library</h2>
          <div className="flex gap-2">
            {(['recent', 'favorites', 'most'] as const).map(view => <button key={view}
              className={`gcc-btn text-xs ${activityView === view ? 'gcc-btn-primary' : ''}`}
              onClick={() => setActivityView(view)}>{view === 'recent' ? 'Recently played' : view === 'favorites' ? 'Favorites' : 'Most played'}</button>)}
          </div>
        </div>
        {(() => {
          const items = activity.filter(item => activityView === 'favorites' ? item.favorite : item.play_count > 0);
          if (activityView === 'most') items.sort((a, b) => b.play_count - a.play_count);
          const tracks = items.slice(0, 12).map(item => item.track);
          return tracks.length ? <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {tracks.map(track => <button key={`${track.provider}:${track.id}`} onClick={() => store.playTrack(track, tracks)}
              className="gcc-card-subtle flex min-w-0 items-center gap-3 text-left">
              <Play size={15} /><span className="min-w-0"><strong className="block truncate text-sm">{track.title}</strong>
                <small className="block truncate text-neutral-400">{track.artist}</small></span>
            </button>)}
          </div> : <p className="text-xs text-neutral-400">No {activityView === 'favorites' ? 'favorites yet. Heart a track below' : 'listening history yet. Play a track to get started'}.</p>;
        })()}
      </section>
      {/* Provider Switcher */}
      <OnlineMusicBrowser />
      <div className="gcc-card flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['local', 'Local Library'],
              ['navidrome', 'Navidrome (OpenSubsonic)'],
              ['spotify', 'Spotify (Planned)'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setProviderTab(id)}
              className={`gcc-btn ${providerTab === id ? 'gcc-btn-primary' : ''}`}
            >
              {id === 'navidrome' && <Server size={14} />}
              {id === 'local' && <FolderPlus size={14} />}
              {id === 'spotify' && <Disc3 size={14} />}
              <span>{label}</span>
            </button>
          ))}
        </div>

        {providerTab !== 'spotify' && (
          <form onSubmit={(e) => void runSearch(e)} className="flex items-center gap-2">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, artist, album…"
                className="gcc-control pl-9"
              />
            </div>
            <button type="submit" disabled={busy || !isTauri()} className="gcc-btn">
              Search
            </button>
          </form>
        )}
      </div>

      {(status || store.error) && (
        <p role="status" className="gcc-alert gcc-alert-warn">
          {store.error || status}
        </p>
      )}

      {providerTab === 'spotify' ? (
        <section className="gcc-card space-y-3">
          <h2 className="text-base font-bold text-white">Spotify / Commercial Catalogs (Planned)</h2>
          <p className="text-sm text-neutral-400">
            Per Onyx&apos;s music streaming research, commercial catalogs are not scraped or extracted from
            unofficial plugins. A future Spotify provider will use official OAuth authorization and the
            supported Web Playback SDK only.
          </p>
        </section>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          {/* Left rail: Provider setup + playlists */}
          <aside className="space-y-4">
            {providerTab === 'local' ? (
              <section className="gcc-card space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">Local Folders</h2>
                  <button
                    type="button"
                    onClick={() => void rescanFolders()}
                    disabled={busy || !isTauri()}
                    className="gcc-btn py-1 text-xs"
                  >
                    <RefreshCw size={12} /> Rescan
                  </button>
                </div>
                <form onSubmit={(e) => void addFolder(e)} className="flex gap-2">
                  <input
                    type="text"
                    value={newFolder}
                    onChange={(e) => setNewFolder(e.target.value)}
                    placeholder="D:\Music\FLAC"
                    className="gcc-control min-w-0 flex-1 text-xs"
                  />
                  <button type="submit" disabled={busy || !isTauri()} className="gcc-btn gcc-btn-primary">
                    <Plus size={14} />
                  </button>
                </form>
                <p className="text-[11px] text-neutral-500">
                  Read-only local indexing. MP3, FLAC, Ogg Vorbis, AAC, M4A and WAV are supported. Opus and WebM may not decode. Nothing is uploaded.
                </p>
                <div className="space-y-1.5">
                  {folders.length === 0 ? (
                    <p className="text-xs text-neutral-500">No folders added yet.</p>
                  ) : (
                    folders.map((f) => (
                      <div key={f.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/25 px-2.5 py-2 text-xs">
                        <span className="truncate text-neutral-300" title={f.path}>{f.path}</span>
                        <button
                          type="button"
                          aria-label={`Remove ${f.path}`}
                          onClick={async () => {
                            await musicService.removeFolder(f.id);
                            await loadLocalState();
                          }}
                          className="text-neutral-500 hover:text-red-400"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </section>
            ) : (
              <section className="gcc-card space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-white">Navidrome Connection</h2>
                  {hasApiKey && (
                    <span className="gcc-pill gcc-pill-emerald text-[10px]">
                      <KeyRound size={10} /> OS Keychain
                    </span>
                  )}
                </div>
                <form onSubmit={(e) => void saveNavidrome(e)} className="space-y-2.5">
                  <input
                    type="text"
                    value={serverUrl}
                    onChange={(e) => setServerUrl(e.target.value)}
                    placeholder="http://127.0.0.1:4533"
                    className="gcc-control text-xs"
                  />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Username"
                    className="gcc-control text-xs"
                  />
                  <input
                    type="password"
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={hasApiKey ? 'Saved in OS Keychain (enter to replace)' : 'Password or API key'}
                    className="gcc-control text-xs"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" disabled={busy || !isTauri()} className="gcc-btn gcc-btn-primary text-xs">
                      Save
                    </button>
                    <button type="button" disabled={busy || !isTauri()} onClick={() => void testNavidrome()} className="gcc-btn text-xs">
                      Test &amp; load
                    </button>
                    {hasApiKey && (
                      <button
                        type="button"
                        onClick={async () => {
                          await musicService.clearNavidromeSecret();
                          setHasApiKey(false);
                          setStatus('Removed Navidrome credential from OS store.');
                        }}
                        className="gcc-btn text-xs"
                      >
                        Clear key
                      </button>
                    )}
                  </div>
                </form>
                {testResult && (
                  <p className={`text-xs ${testResult.ok ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {testResult.message}
                    {testResult.server_version ? ` (v${testResult.server_version})` : ''}
                  </p>
                )}
              </section>
            )}

            {/* Playlists */}
            <section className="gcc-card space-y-3">
              <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                <ListMusic size={15} className="text-emerald-400" />
                {providerTab === 'navidrome' ? 'Server Playlists' : 'Local Playlists'}
              </h2>
              {providerTab === 'local' ? (
                <>
                  <form onSubmit={(e) => void createPlaylist(e)} className="flex gap-2">
                    <input
                      type="text"
                      value={newPlaylistName}
                      onChange={(e) => setNewPlaylistName(e.target.value)}
                      placeholder="New playlist name"
                      className="gcc-control min-w-0 flex-1 text-xs"
                    />
                    <button type="submit" disabled={!isTauri()} className="gcc-btn">
                      <Plus size={14} />
                    </button>
                  </form>
                  <div className="space-y-1.5">
                    {playlists.map((pl) => (
                      <div key={pl.id} className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/25 px-2.5 py-2 text-xs">
                        <button type="button" onClick={() => openLocalPlaylist(pl)} className="min-w-0 truncate text-left text-neutral-200">{pl.name} ({pl.items.length})</button>
                        <button type="button" onClick={async () => {
                          try {
                            setPlaylistText(await musicService.exportLocalPlaylist(pl.id));
                            setPlaylistIoOpen(true);
                            setStatus('Playlist exported to the M3U text field below.');
                          } catch (error) { setStatus(String(error)); }
                        }} className="text-neutral-400 hover:text-white">Export</button>
                        <button
                          type="button"
                          onClick={async () => {
                            await musicService.deletePlaylist(pl.id);
                            setPlaylists(await musicService.listPlaylists());
                          }}
                          className="text-neutral-500 hover:text-red-400"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                  <details className="text-xs" open={playlistIoOpen} onToggle={e => setPlaylistIoOpen(e.currentTarget.open)}>
                    <summary className="cursor-pointer text-neutral-300">Import / export M3U</summary>
                    <div className="mt-3 space-y-2">
                      <p className="text-neutral-400">Paste M3U text with full paths to indexed local tracks. Exported text can be copied into an M3U file.</p>
                      <input className="gcc-control" placeholder="Imported playlist name" value={importName} onChange={e => setImportName(e.target.value)} />
                      <textarea className="gcc-control min-h-24" aria-label="M3U playlist text" value={playlistText} onChange={e => setPlaylistText(e.target.value)} />
                      <button className="gcc-btn" disabled={!importName.trim() || !playlistText.trim()} onClick={async () => {
                        try {
                          const result = await musicService.importLocalPlaylist(importName, playlistText);
                          setPlaylists(await musicService.listPlaylists());
                          setStatus(`Imported ${result.matched} tracks; ${result.skipped} unmatched.`);
                          setImportName(''); setPlaylistText('');
                        } catch (error) { setStatus(String(error)); }
                      }}>Import playlist</button>
                    </div>
                  </details>
                </>
              ) : (
                <div className="space-y-1.5">
                  {remotePlaylists.length === 0 ? (
                    <p className="text-xs text-neutral-500">Test connection to load server playlists.</p>
                  ) : (
                    remotePlaylists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => void openRemotePlaylist(pl)}
                        className="flex w-full items-center justify-between rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-left text-xs hover:border-emerald-500/40"
                      >
                        <span className="truncate text-neutral-200">{pl.name}</span>
                        <span className="text-neutral-500">{pl.track_count}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </section>
          </aside>

          {/* Track list */}
          <section className="gcc-card space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">
                {providerTab === 'navidrome' ? 'Navidrome Tracks' : 'Local Tracks'} ({activeTracks.length})
              </h2>
              <button type="button" className="gcc-btn text-xs" aria-pressed={duplicatesOnly}
                onClick={() => setDuplicatesOnly(v => !v)}>{duplicatesOnly ? 'Show all tracks' : `Review duplicates (${duplicateCandidates.size})`}</button>
            </div>

            {visibleTracks.length === 0 ? (
              <p className="py-10 text-center text-xs text-neutral-500">
                {duplicatesOnly ? 'No matching duplicate candidates in this view.' : providerTab === 'local'
                  ? 'Add a local music folder on the left to start listening.'
                  : 'Connect to Navidrome and search or open a playlist.'}
              </p>
            ) : (
              <div className="max-h-[420px] space-y-1 overflow-y-auto">
                {visibleTracks.map((track) => {
                  const isCurrent = currentTrack?.id === track.id && currentTrack?.provider === track.provider;
                  return (
                    <div
                      key={`${track.provider}:${track.id}`}
                      className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs transition-colors ${
                        isCurrent ? 'bg-emerald-500/15 text-white' : 'hover:bg-white/5 text-neutral-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => store.playTrack(track, activeTracks)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <Play size={13} className={isCurrent ? 'text-emerald-400' : 'text-neutral-500'} />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-white">{track.title}</p>
                          <p className="truncate text-[11px] text-neutral-400">
                            {track.artist} · {track.album} · {track.format.toUpperCase()}
                          </p>
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-2">
                        <button type="button" aria-label={`Favorite ${track.title}`}
                          aria-pressed={activity.some(item => item.track.id === track.id && item.track.provider === track.provider && item.favorite)}
                          onClick={() => void toggleFavorite(track)} className="text-neutral-400 hover:text-red-400">
                          <Heart size={15} className={activity.some(item => item.track.id === track.id && item.track.provider === track.provider && item.favorite) ? 'fill-red-400 text-red-400' : ''} />
                        </button>
                        {playlists.length > 0 && <select aria-label={`Add ${track.title} to playlist`} value=""
                          className="gcc-control w-auto max-w-28 text-[10px]" onChange={async e => {
                            if (!e.target.value) return;
                            try {
                              await musicService.addPlaylistItem(Number(e.target.value), track);
                              setPlaylists(await musicService.listPlaylists());
                              setStatus('Added to playlist.');
                            } catch (error) { setStatus(String(error)); }
                          }}>
                          <option value="">Add to list</option>
                          {playlists.map(pl => <option key={pl.id} value={pl.id}>{pl.name}</option>)}
                        </select>}
                        {track.duration_ms != null && (
                          <span className="font-mono text-[11px] text-neutral-500">
                            {fmtTime(track.duration_ms / 1000)}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => store.addToQueue(track)}
                          className="rounded-md border border-white/10 px-2 py-1 text-[10px] hover:border-emerald-500/40"
                        >
                          + Queue
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {lastSession && !store.queue.length && <button className="gcc-btn" onClick={() => {
        const track = lastSession.queue[lastSession.currentIndex];
        store.setVolume(lastSession.volume);
        store.playTrack(track, lastSession.queue);
        store.setTime(lastSession.currentTime);
      }}>Resume last listening session</button>}
      <div className="gcc-music-dock"><MusicPlayer onQueue={() => setShowQueue(v => !v)} /></div>
      <details className="gcc-card">
        <summary className="cursor-pointer text-sm font-semibold">Local playback settings</summary>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="text-xs" htmlFor="music-output">Music output</label>
          <select id="music-output" className="gcc-control w-auto" value={musicOutput} onChange={event => {
            const value = event.target.value;
            setMusicOutput(value);
            try { localStorage.setItem('onyx.music.output', value); } catch { /* Storage unavailable */ }
          }}>
            <option value="">System default</option>
            {musicOutput && !outputs.includes(musicOutput) && <option value={musicOutput}>{musicOutput}</option>}
            {outputs.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <button className="gcc-btn" disabled={!isTauri()} onClick={() => {
            void invoke<string[]>('music_native_outputs').then(setOutputs).catch(error => setStatus(String(error)));
          }}>Refresh devices</button>
          <span className="text-xs text-neutral-400">Applies when the next local track starts.</span>
        </div>
      </details>
      <details className="gcc-card">
        <summary className="cursor-pointer text-sm font-semibold">Music source capabilities</summary>
        <div className="mt-3 space-y-2">
          {providers.map(provider => <div key={provider.id} className="rounded-lg border border-white/10 p-3 text-xs">
            <strong>{provider.name}</strong> · {provider.available ? 'Available' : 'Planned'}
            {provider.available && <p className="mt-1 text-neutral-400">
              {Object.entries(provider.capabilities).filter(([, supported]) => supported).map(([name]) => name).join(' · ')}
            </p>}
          </div>)}
        </div>
      </details>
      <details className="gcc-card">
        <summary className="cursor-pointer text-sm font-semibold">Gaming performance</summary>
        <div className="mt-3 space-y-3 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={gamingMode} onChange={e => {
            setGamingMode(e.target.checked); setGamingMusicMode(e.target.checked);
          }} /> Reduce music animations while a game is running</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={duckVoice} onChange={e => {
            setDuckVoice(e.target.checked); setVoiceDucking(e.target.checked);
          }} /> Lower music volume during voice calls</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={controllerShortcuts} onChange={e => {
            setControllerShortcuts(e.target.checked); setMusicControllerEnabled(e.target.checked);
          }} /> Enable controller music shortcuts</label>
          {controllerShortcuts && <p className="text-xs text-neutral-400">While ONYX is focused, hold both bumpers and press D-pad up to play or pause, left for previous, or right for next.</p>}
        </div>
      </details>
      <ExternalMediaPanel />
      <details className="gcc-card">
        <summary className="cursor-pointer text-sm font-semibold">Automatic game playlists</summary>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <select className="gcc-control w-auto" aria-label="Game for music profile" value={gameRuleId} onChange={e => setGameRuleId(e.target.value)}>
            <option value="">Select game</option>
            {games.filter(g => g.is_installed).map(game => <option key={game.id} value={game.id}>{game.title}</option>)}
          </select>
          {gameRuleId && <>
            <select className="gcc-control w-auto" aria-label="Game playlist" value={rules[gameRuleId]?.playlistId ?? ''} onChange={e => {
              const next = { ...rules };
              if (e.target.value) next[gameRuleId] = { playlistId: Number(e.target.value), volume: next[gameRuleId]?.volume ?? 0.5 };
              else delete next[gameRuleId];
              setRules(next); saveGameMusicRules(next);
            }}>
              <option value="">Off</option>
              {playlists.map(pl => <option key={pl.id} value={pl.id}>{pl.name}</option>)}
            </select>
            {rules[gameRuleId] && <label className="flex items-center gap-2 text-xs">Volume
              <input type="range" min="0" max="1" step=".05" value={rules[gameRuleId].volume} onChange={e => {
                const next = { ...rules, [gameRuleId]: { ...rules[gameRuleId], volume: Number(e.target.value) } };
                setRules(next); saveGameMusicRules(next);
              }} />
            </label>}
          </>}
        </div>
        <p className="mt-2 text-xs text-neutral-400">When a tracked game starts, play its playlist. Previous playback resumes when the game ends.</p>
      </details>

      {showQueue && (
        <div className="gcc-card fixed bottom-24 right-4 z-30 max-h-64 w-80 space-y-2 overflow-y-auto bg-neutral-950/95 p-3">
          <div className="flex items-center justify-between text-xs font-bold text-white">
            <span>Up next</span>
            <button type="button" onClick={store.clearQueue} className="text-[11px] text-neutral-400 hover:text-white">
              Clear
            </button>
          </div>
          {store.queue.map((t, i) => (
            <div key={`${t.provider}:${t.id}:${i}`} className="flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => store.playTrack(t, store.queue)}
                className={`truncate text-left ${i === store.currentIndex ? 'font-bold text-emerald-400' : 'text-neutral-300'}`}
              >
                {t.title}
              </button>
              <button type="button" onClick={() => store.removeFromQueue(i)} className="text-neutral-500 hover:text-red-400">
                <Trash2 size={12} />
              </button>
              <button type="button" disabled={i === 0} aria-label="Move track up" onClick={() => store.moveQueueItem(i, i - 1)}>↑</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
