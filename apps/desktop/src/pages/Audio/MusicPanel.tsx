import React, { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import {
  Disc3,
  FolderPlus,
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
import {
  musicService,
  type MusicFolderRecord,
  type MusicPlaylistRecord,
  type MusicTrack,
  type NavidromeTestResult,
  type RemotePlaylistSummary,
} from '../../services/musicService';
import { useMusicStore } from '../../stores/useMusicStore';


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
  const [serverUrl, setServerUrl] = useState('http://127.0.0.1:4533');
  const [username, setUsername] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [hasApiKey, setHasApiKey] = useState(false);
  const [testResult, setTestResult] = useState<NavidromeTestResult | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [showQueue, setShowQueue] = useState(false);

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
  }, []);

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

  return (
    <div className="space-y-4 pb-24">
      {/* Provider Switcher */}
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
                  Read-only local indexing (.mp3, .flac, .ogg, .opus, .m4a, .wav). Nothing is uploaded.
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
                        <span className="truncate text-neutral-200">{pl.name} ({pl.items.length})</span>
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
              <span className="text-[11px] text-neutral-500">Credentials stay in Rust · loopback proxy</span>
            </div>

            {activeTracks.length === 0 ? (
              <p className="py-10 text-center text-xs text-neutral-500">
                {providerTab === 'local'
                  ? 'Add a local music folder on the left to start listening.'
                  : 'Connect to Navidrome and search or open a playlist.'}
              </p>
            ) : (
              <div className="max-h-[420px] space-y-1 overflow-y-auto">
                {activeTracks.map((track) => {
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

      <div className="gcc-music-dock"><MusicPlayer onQueue={() => setShowQueue(v => !v)} /></div>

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
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
