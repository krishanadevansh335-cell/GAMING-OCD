import { useEffect, useState } from 'react';
import { Clock, Download, Gauge, Gamepad2, Play, Save, SlidersHorizontal, Sparkles } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useGameStore } from '../../stores/useGameStore';
import { describeLaunchOutcome, gamePlayStats } from '../../services/libraryModel.mjs';
import { Artwork } from '../../components/Artwork';
import { isArtworkReference } from '../../services/artwork';
import { displayFontForGame } from '../../services/adaptiveTypography';
import { useAppearanceStore } from '../../stores/useAppearanceStore';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import './GameProfilesPage.css';

export interface GameProfile {
  power_preset_id: string | null;
  apply_power_on_launch: boolean;
  hud_corner: string;
  hud_scale: number;
  recording_quality: 'balanced' | 'high' | 'ultra';
  recording_microphone: boolean;
  launch_arguments: string[];
}
interface Benchmark {
  session_id: string;
  game_id: string;
  created_at: string;
  metrics: { average_fps: number | null; low_1_percent: number | null; stutter_count: number };
}

export function GameProfilesPage({ embedded = false }: { embedded?: boolean }) {
  const games = useGameStore(s => s.games);
  const selected = useGameStore(s => s.selectedGame);
  const select = useGameStore(s => s.setSelectedGame);
  const launch = useGameStore(s => s.launchCurrentGame);
  const loadGames = useGameStore(s => s.loadGames);
  const sessions = useGameStore(s => s.sessions);
  const loadSessions = useGameStore(s => s.loadSessions);
  const [profile, setProfile] = useState<GameProfile | null>(null);
  const [benchmarks, setBenchmarks] = useState<Benchmark[]>([]);
  const [args, setArgs] = useState('');
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [gameFilter, setGameFilter] = useState<'all' | 'installed' | 'not-installed'>('all');
  const typography = useAppearanceStore(s => s.typography);

  useEffect(() => {
    if (!isTauri()) return;
    void loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    setProfile(null);
    setBenchmarks([]);
    setMessage(null);
    if (!selected || !isTauri()) return;
    let cancelled = false;
    void invoke<GameProfile>('get_game_profile', { id: selected.id })
      .then(p => { if (!cancelled) { setProfile(p); setArgs(p.launch_arguments.join('\n')); } })
      .catch(e => { if (!cancelled) setMessage({ text: String(e), error: true }); });
    void invoke<Benchmark[]>('get_game_benchmarks', { id: selected.id })
      .then(b => { if (!cancelled) setBenchmarks(b); })
      .catch(e => { if (!cancelled) setMessage({ text: String(e), error: true }); });
    return () => { cancelled = true; };
  }, [selected?.id]);

  function update<K extends keyof GameProfile>(key: K, value: GameProfile[K]) {
    setProfile(p => p ? { ...p, [key]: value } : p);
  }

  async function save() {
    if (!selected || !profile) return;
    setBusy(true);
    setMessage(null);
    try {
      const next = {
        ...profile,
        power_preset_id: null,
        apply_power_on_launch: false,
        launch_arguments: args.split(/\r?\n/).filter(a => a.length > 0),
      };
      await invoke('save_game_profile', { id: selected.id, profile: next });
      setProfile(next);
      setMessage({ text: 'Profile saved.' });
      await loadGames();
    } catch (e) { setMessage({ text: String(e), error: true }); }
    finally { setBusy(false); }
  }

  async function play() {
    if (!selected) return;
    setBusy(true);
    try {
      const outcome = await launch(selected.id);
      setMessage({ text: describeLaunchOutcome(outcome), error: outcome.status === 'failed' });
    } catch (e) { setMessage({ text: String(e), error: true }); }
    finally { setBusy(false); }
  }

  const history = sessions.filter(s => s.game_id === selected?.id && s.status === 'exited');
  const playStats = selected ? gamePlayStats(sessions).get(selected.id) : undefined;
  const seconds = playStats?.seconds ?? 0;
  const reports = benchmarks.filter(b => b.game_id === selected?.id);
  const direct = selected?.launch_action.kind === 'executable';
  const filteredGames = games.filter(g => gameFilter === 'all' || (gameFilter === 'installed' ? g.is_installed : !g.is_installed));

  return (
    <div className="gcc-content-page gcc-profiles-page">
      {!embedded && <header className="gcc-page-header">
        <h2>Game Profiles</h2>
        <p>Inspect playtime, benchmark history, metadata, and per-game launch and recording preferences.</p>
      </header>}

      <div className="gcc-profile-picker">
        <label className="gcc-profile-select">
          Selected game
          <select
            aria-label="Select game profile"
            className="gcc-control"
            value={selected?.id ?? ''}
            onChange={e => select(games.find(g => g.id === e.target.value) ?? null)}
          >
            {!games.length && <option value="">No games in library</option>}
            {selected && !filteredGames.some(g => g.id === selected.id) && <option value={selected.id}>{selected.title} · {selected.platform}</option>}
            {filteredGames.map(g => <option key={g.id} value={g.id}>{g.title} · {g.platform}</option>)}
          </select>
        </label>
        <label className="gcc-profile-select gcc-profile-filter">
          Library filter
          <select className="gcc-control" value={gameFilter} onChange={e => setGameFilter(e.target.value as typeof gameFilter)}>
            <option value="all">All games</option>
            <option value="installed">Installed</option>
            <option value="not-installed">Not installed</option>
          </select>
        </label>
        {selected && (
          <div className="flex flex-wrap gap-2 self-end">
            <Button variant="primary" disabled={busy || !selected.is_installed || !isTauri()} onClick={() => void play()}>
              <Play size={15} /> Launch game
            </Button>
          </div>
        )}
      </div>

      {!isTauri() && <p className="gcc-alert gcc-alert-warn">Per-game profiles are saved and applied inside the desktop application.</p>}
      {message && <p role="status" className={`gcc-alert ${message.error ? 'gcc-alert-err' : 'gcc-alert-ok'}`}>{message.text}</p>}

      {!selected && (
        <PanelState icon={Gamepad2} title={games.length ? 'Select a game to inspect its profile' : 'No games in your library yet'}
          description={games.length ? 'Choose a game above or open its details from the Game Launcher.' : 'Scan or import a game in the Game Launcher first.'} />
      )}

      {selected && (
        <section className="gcc-card gcc-profile-summary overflow-hidden p-0">
          {isArtworkReference(selected.metadata?.background_art) && (
            <div className="relative h-48 w-full overflow-hidden border-b border-neutral-800">
              <Artwork
                src={selected.metadata.background_art}
                alt=""
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#101512] via-[#10151266] to-transparent" />
            </div>
          )}
          <div className="gcc-profile-summary-body">
            <div className="flex flex-wrap items-center gap-3">
              {selected.metadata?.icon_art?.startsWith('https://') ? (
                <Artwork src={selected.metadata.icon_art} alt="" className="h-12 w-12 rounded-xl border border-neutral-800 object-cover" />
              ) : (
                <div className="grid h-12 w-12 place-items-center rounded-xl border border-neutral-800 bg-neutral-950 text-emerald-400">
                  <Gamepad2 size={22} />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h3 className="gcc-game-display gcc-profile-title" style={{ fontFamily: displayFontForGame(selected, typography) }}>{selected.title}</h3>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge variant={selected.is_installed ? 'live' : 'outline'}>
                    {selected.is_installed ? 'Installed' : 'Not installed'}
                  </Badge>
                  <Badge>{selected.platform}</Badge>
                  {selected.metadata?.release_date && <span className="gcc-pill">Released {selected.metadata.release_date}</span>}
                </div>
              </div>
            </div>

            <div className="gcc-profile-stats">
              <div className="gcc-metric-tile">
                <span className="gcc-metric-label"><Clock size={14} className="text-emerald-400" /> Verified playtime</span>
                <strong className="gcc-metric-value">{Math.floor(seconds / 3600)}h {Math.floor((seconds % 3600) / 60)}m</strong>
              </div>
              <div className="gcc-metric-tile">
                <span className="gcc-metric-label"><Sparkles size={14} className="text-emerald-400" /> Completed sessions</span>
                <strong className="gcc-metric-value">{history.length}</strong>
              </div>
              <div className="gcc-metric-tile">
                <span className="gcc-metric-label"><Gauge size={14} className="text-emerald-400" /> Saved benchmarks</span>
                <strong className="gcc-metric-value">{reports.length}</strong>
              </div>
            </div>

            {selected.metadata?.description ? (
              <p className="max-w-3xl text-sm leading-relaxed text-neutral-300">{selected.metadata.description}</p>
            ) : (
              <p className="text-xs text-neutral-400">Store details unavailable. Retry with Update details in Game Launcher.</p>
            )}
            <p className="gcc-profile-download-note"><Download size={14} /> {selected.platform === 'Manual' ? 'Managed locally' : `Updates managed in ${selected.launcher === 'Heroic' ? 'Heroic' : selected.platform}`}</p>

            {(selected.metadata?.genres?.length || selected.metadata?.developer || selected.metadata?.publisher || selected.metadata?.source) && (
              <div className="flex flex-wrap gap-2 border-t border-neutral-800/80 pt-3">
                {selected.metadata.genres?.map(g => <span key={g} className="gcc-pill gcc-pill-emerald">{g}</span>)}
                {selected.metadata.developer && <span className="gcc-pill">Dev · {selected.metadata.developer}</span>}
                {selected.metadata.publisher && <span className="gcc-pill">Pub · {selected.metadata.publisher}</span>}
                {selected.metadata.source && <span className="gcc-pill gcc-pill-slate">Source · {selected.metadata.source}</span>}
              </div>
            )}
          </div>
        </section>
      )}

      {selected && profile && (
        <>
          <section className="gcc-card space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800/80 pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={17} className="text-emerald-400" />
                <h3 className="text-base font-bold text-white">Profile settings</h3>
              </div>
              <span className="text-xs text-neutral-500">Save changes before launching.</span>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="gcc-profile-setting-group space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Launch</h4>
                <label className="block space-y-1 text-xs font-medium text-neutral-300">
                  Launch arguments (one per line)
                  <textarea
                    className="gcc-control font-mono text-xs"
                    disabled={!direct}
                    value={args}
                    onChange={e => setArgs(e.target.value)}
                    placeholder={direct ? '-windowed\n-noborder' : 'Unavailable for store URI handoffs'}
                    rows={3}
                  />
                </label>
              </div>

              <div className="gcc-profile-setting-group space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Recording</h4>
                <label className="block space-y-1 text-xs font-medium text-neutral-300">
                  Recording quality
                  <select className="gcc-control" value={profile.recording_quality} onChange={e => update('recording_quality', e.target.value as GameProfile['recording_quality'])}>
                    <option value="balanced">Balanced (8 Mbps)</option>
                    <option value="high">High (20 Mbps)</option>
                    <option value="ultra">Ultra (35 Mbps)</option>
                  </select>
                </label>
                <label className="flex items-center gap-2.5 text-sm text-neutral-300">
                  <input type="checkbox" checked={profile.recording_microphone} onChange={e => update('recording_microphone', e.target.checked)} />
                  Include microphone in recordings
                </label>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button className="gcc-btn gcc-btn-primary" disabled={busy} onClick={() => void save()}>
                <Save size={15} /> Save profile
              </button>
              <button className="gcc-btn" disabled={busy || !selected.is_installed} onClick={() => void play()}>
                <Play size={15} /> Launch saved profile
              </button>
            </div>
          </section>

        </>
      )}
    </div>
  );
}
import { PanelState } from '../../components/PanelState';
