import { useEffect, useState } from 'react';
import { Clock, Gauge, Gamepad2, Monitor, Play, Save, SlidersHorizontal, Sparkles } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useGameStore } from '../../stores/useGameStore';
import { describeLaunchOutcome, gamePlayStats } from '../../services/libraryModel.mjs';
import { Artwork } from '../../components/Artwork';
import { displayFontForGame, displayFonts, type DisplayFont } from '../../services/adaptiveTypography';
import { useAppearanceStore } from '../../stores/useAppearanceStore';

export interface GameProfile {
  power_preset_id: string | null;
  apply_power_on_launch: boolean;
  hud_corner: string;
  hud_scale: number;
  recording_quality: 'balanced' | 'high' | 'ultra';
  recording_microphone: boolean;
  launch_arguments: string[];
}
interface Preset { id: string; name: string }
interface Benchmark {
  session_id: string;
  game_id: string;
  created_at: string;
  metrics: { average_fps: number | null; low_1_percent: number | null; stutter_count: number };
}

const fmt = (n: number | null) => n == null ? '—' : n.toFixed(1);

export function GameProfilesPage() {
  const games = useGameStore(s => s.games);
  const selected = useGameStore(s => s.selectedGame);
  const select = useGameStore(s => s.setSelectedGame);
  const launch = useGameStore(s => s.launchCurrentGame);
  const loadGames = useGameStore(s => s.loadGames);
  const sessions = useGameStore(s => s.sessions);
  const loadSessions = useGameStore(s => s.loadSessions);
  const [profile, setProfile] = useState<GameProfile | null>(null);
  const [savedProfile, setSavedProfile] = useState<GameProfile | null>(null);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [benchmarks, setBenchmarks] = useState<Benchmark[]>([]);
  const [args, setArgs] = useState('');
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [hudOpen, setHudOpen] = useState(false);
  const typography = useAppearanceStore(s => s.typography);
  const setGameFont = useAppearanceStore(s => s.setGameFont);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    void invoke<{ presets: Preset[] }>('get_game_mode_presets_state')
      .then(s => { if (!cancelled) setPresets(s.presets); })
      .catch(e => { if (!cancelled) setMessage({ text: String(e), error: true }); });
    void invoke<boolean>('is_performance_hud_open')
      .then(v => { if (!cancelled) setHudOpen(v); })
      .catch(() => {});
    void loadSessions();
    return () => { cancelled = true; };
  }, [loadSessions]);

  useEffect(() => {
    setProfile(null);
    setSavedProfile(null);
    setBenchmarks([]);
    setMessage(null);
    if (!selected || !isTauri()) return;
    let cancelled = false;
    void invoke<GameProfile>('get_game_profile', { id: selected.id })
      .then(p => { if (!cancelled) { setProfile(p); setSavedProfile(p); setArgs(p.launch_arguments.join('\n')); } })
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
      const next = { ...profile, launch_arguments: args.split(/\r?\n/).filter(a => a.length > 0) };
      await invoke('save_game_profile', { id: selected.id, profile: next });
      setProfile(next);
      setSavedProfile(next);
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

  async function toggleHud() {
    if (!savedProfile) return;
    try {
      setHudOpen(await invoke<boolean>('toggle_performance_hud', { corner: savedProfile.hud_corner, scale: savedProfile.hud_scale }));
    } catch (e) { setMessage({ text: String(e), error: true }); }
  }

  const history = sessions.filter(s => s.game_id === selected?.id && s.status === 'exited');
  const playStats = selected ? gamePlayStats(sessions).get(selected.id) : undefined;
  const seconds = playStats?.seconds ?? 0;
  const reports = benchmarks.filter(b => b.game_id === selected?.id);
  const direct = selected?.launch_action.kind === 'executable';

  return (
    <div className="gcc-content-page">
      <header className="gcc-page-header">
        <h2>Game Profiles</h2>
        <p>Inspect playtime, benchmark history, metadata, and per-game launch, HUD, and recording preferences.</p>
      </header>

      <div className="gcc-card flex flex-wrap items-center justify-between gap-3 p-4">
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-xs font-semibold text-neutral-400">
          Selected game
          <select
            aria-label="Select game profile"
            className="gcc-control"
            value={selected?.id ?? ''}
            onChange={e => select(games.find(g => g.id === e.target.value) ?? null)}
          >
            {!games.length && <option value="">No games in library</option>}
            {games.map(g => <option key={g.id} value={g.id}>{g.title} · {g.platform}</option>)}
          </select>
        </label>
        {selected && (
          <div className="flex flex-wrap gap-2 self-end">
            <button className="gcc-btn gcc-btn-primary" disabled={busy || !selected.is_installed || !isTauri()} onClick={() => void play()}>
              <Play size={15} /> Launch game
            </button>
          </div>
        )}
      </div>

      {!isTauri() && <p className="gcc-alert gcc-alert-warn">Per-game profiles are saved and applied inside the desktop application.</p>}
      {message && <p role="status" className={`gcc-alert ${message.error ? 'gcc-alert-err' : 'gcc-alert-ok'}`}>{message.text}</p>}

      {!selected && (
        <div className="gcc-empty">
          <Gamepad2 size={30} className="text-neutral-500" />
          <h4>{games.length ? 'Select a game to inspect its profile' : 'No games in your library yet'}</h4>
          <p>{games.length ? 'Choose a game above or click Game details from the Game Launcher.' : 'Scan or import a game in the Game Launcher first.'}</p>
        </div>
      )}

      {selected && (
        <section className="gcc-card overflow-hidden p-0">
          {selected.metadata?.background_art?.startsWith('https://') && (
            <div className="relative h-48 w-full overflow-hidden border-b border-neutral-800">
              <Artwork
                src={selected.metadata.background_art}
                alt=""
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#101512] via-[#10151266] to-transparent" />
            </div>
          )}
          <div className="space-y-4 p-5">
            <div className="flex flex-wrap items-center gap-3">
              {selected.metadata?.icon_art?.startsWith('https://') ? (
                <Artwork src={selected.metadata.icon_art} alt="" className="h-12 w-12 rounded-xl border border-neutral-800 object-cover" />
              ) : (
                <div className="grid h-12 w-12 place-items-center rounded-xl border border-neutral-800 bg-neutral-950 text-emerald-400">
                  <Gamepad2 size={22} />
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h3 className="gcc-game-display truncate text-xl font-bold text-white" style={{ fontFamily: displayFontForGame(selected, typography) }}>{selected.title}</h3>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <span className={`gcc-pill ${selected.is_installed ? 'gcc-pill-emerald' : 'gcc-pill-slate'}`}>
                    {selected.is_installed ? 'Installed' : 'Not installed'}
                  </span>
                  <span className="gcc-pill">{selected.platform}</span>
                  {selected.metadata?.release_date && <span className="gcc-pill">Released {selected.metadata.release_date}</span>}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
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
              <p className="text-xs text-neutral-500">Additional store metadata is unavailable. Use Update details in the Game Launcher to retry.</p>
            )}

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
          <section className="gcc-card space-y-2">
            <label className="block space-y-1 text-sm text-neutral-300" htmlFor="game-display-font">
              Game title font
              <select id="game-display-font" className="gcc-control" disabled={!typography.enabled} value={typography.overrides[selected.id] ?? 'auto'} onChange={event => setGameFont(selected.id, event.target.value as DisplayFont)}>
                {displayFonts.map(font => <option key={font.id} value={font.id}>{font.label}</option>)}
              </select>
            </label>
            <p className="text-xs text-neutral-400">Saved on this device. Install Crazy Killer locally to use it for Soulslike titles. Permanent Marker is the bundled fallback.</p>
          </section>
          <section className="gcc-card space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800/80 pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={17} className="text-emerald-400" />
                <h3 className="text-base font-bold text-white">Profile settings</h3>
              </div>
              <span className="text-xs text-neutral-500">Save changes before launching or opening the HUD.</span>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="gcc-card-subtle space-y-3">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Power &amp; launch</h4>
                <label className="block space-y-1 text-xs font-medium text-neutral-300">
                  Power preset
                  <select className="gcc-control" value={profile.power_preset_id ?? ''} onChange={e => update('power_preset_id', e.target.value || null)}>
                    <option value="">Default (unchanged)</option>
                    {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <label className="flex items-start gap-2.5 text-sm text-neutral-300">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={profile.apply_power_on_launch}
                    onChange={e => update('apply_power_on_launch', e.target.checked)}
                  />
                  <span>
                    Apply preset on launch and restore after verified exit
                    <span className="block text-xs text-neutral-500">Unverified store handoffs may require manual restore in Performance.</span>
                  </span>
                </label>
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

              <div className="gcc-card-subtle space-y-3">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-400">
                  <Monitor size={13} /> Overlay &amp; recording
                </h4>
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 text-xs font-medium text-neutral-300">
                    HUD position
                    <select className="gcc-control" value={profile.hud_corner} onChange={e => update('hud_corner', e.target.value)}>
                      {['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                  <label className="space-y-1 text-xs font-medium text-neutral-300">
                    HUD size
                    <select className="gcc-control" value={profile.hud_scale} onChange={e => update('hud_scale', Number(e.target.value))}>
                      {[75, 100, 125, 150].map(n => <option key={n} value={n}>{n}%</option>)}
                    </select>
                  </label>
                </div>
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
              <button className="gcc-btn" onClick={() => void toggleHud()}>
                <Monitor size={15} /> {hudOpen ? 'Close HUD' : 'Open saved HUD'}
              </button>
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-2">
            <section className="gcc-card space-y-3">
              <h3 className="flex items-center gap-2 text-base font-bold text-white"><Clock size={16} className="text-emerald-400" /> Playtime history</h3>
              {!history.length ? (
                <div className="gcc-empty py-6">
                  <p>No verified completed sessions yet.</p>
                </div>
              ) : (
                <div>
                  {history.slice(0, 10).map(s => (
                    <div key={s.id} className="gcc-kv-row text-xs">
                      <span>{s.started_at}</span>
                      <strong>{Math.floor(s.playtime_seconds / 60)}m {s.playtime_seconds % 60}s</strong>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="gcc-card space-y-3">
              <h3 className="flex items-center gap-2 text-base font-bold text-white"><Gauge size={16} className="text-emerald-400" /> FPS benchmarks</h3>
              {!reports.length ? (
                <div className="gcc-empty py-6">
                  <p>No saved benchmarks yet. Capture a session on the Performance page.</p>
                </div>
              ) : (
                <div>
                  {reports.slice(0, 10).map(b => (
                    <div key={b.session_id} className="gcc-kv-row text-xs">
                      <span>{b.created_at}</span>
                      <strong>{fmt(b.metrics.average_fps)} avg · {fmt(b.metrics.low_1_percent)} 1% low · {b.metrics.stutter_count} stutters</strong>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
