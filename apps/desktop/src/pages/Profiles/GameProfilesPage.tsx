import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useGameStore } from '../../stores/useGameStore';
import { describeLaunchOutcome } from '../../services/libraryModel.mjs';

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
interface Benchmark { session_id: string; game_id: string; created_at: string; metrics: { average_fps: number | null; low_1_percent: number | null; stutter_count: number } }
const button = 'rounded-lg border border-neutral-700 px-3 py-2 text-sm text-neutral-200 hover:border-emerald-600 disabled:opacity-40';
const panel = 'space-y-3 rounded-xl border border-neutral-800 bg-neutral-900/50 p-5';
const input = 'rounded bg-neutral-950 p-2 text-sm text-neutral-200';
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
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [hudOpen, setHudOpen] = useState(false);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    void invoke<{ presets: Preset[] }>('get_game_mode_presets_state').then(s => { if (!cancelled) setPresets(s.presets); }).catch(e => { if (!cancelled) setMessage(String(e)); });
    void invoke<Benchmark[]>('get_benchmark_history').then(b => { if (!cancelled) setBenchmarks(b); }).catch(e => { if (!cancelled) setMessage(String(e)); });
    void invoke<boolean>('is_performance_hud_open').then(v => { if (!cancelled) setHudOpen(v); }).catch(() => {});
    void loadSessions();
    return () => { cancelled = true; };
  }, [loadSessions]);

  useEffect(() => {
    setProfile(null); setSavedProfile(null); setMessage('');
    if (!selected || !isTauri()) return;
    let cancelled = false;
    void invoke<GameProfile>('get_game_profile', { id: selected.id }).then(p => {
      if (!cancelled) { setProfile(p); setSavedProfile(p); setArgs(p.launch_arguments.join('\n')); }
    }).catch(e => { if (!cancelled) setMessage(String(e)); });
    return () => { cancelled = true; };
  }, [selected?.id]);

  function update<K extends keyof GameProfile>(key: K, value: GameProfile[K]) {
    setProfile(p => p ? { ...p, [key]: value } : p);
  }
  async function save() {
    if (!selected || !profile) return;
    setBusy(true); setMessage('');
    try {
      const next = { ...profile, launch_arguments: args.split(/\r?\n/).filter(a => a.length > 0) };
      await invoke('save_game_profile', { id: selected.id, profile: next });
      setProfile(next); setSavedProfile(next); setMessage('Profile saved.');
      await loadGames();
    } catch (e) { setMessage(String(e)); }
    finally { setBusy(false); }
  }
  async function play() {
    if (!selected) return;
    setBusy(true);
    try { setMessage(describeLaunchOutcome(await launch(selected.id))); }
    catch (e) { setMessage(String(e)); }
    finally { setBusy(false); }
  }
  async function toggleHud() {
    if (!savedProfile) return;
    try { setHudOpen(await invoke<boolean>('toggle_performance_hud', { corner: savedProfile.hud_corner, scale: savedProfile.hud_scale })); }
    catch (e) { setMessage(String(e)); }
  }
  const history = sessions.filter(s => s.game_id === selected?.id && s.status === 'exited');
  const reports = benchmarks.filter(b => b.game_id === selected?.id);
  const direct = selected?.launch_action.kind === 'executable';
  return <div className="gcc-content-page space-y-5">
    <header className="gcc-page-header"><h2 className="text-2xl font-bold text-white">Game Profiles</h2>
      <p className="text-sm text-neutral-400">Save individual settings and review performance for each game.</p></header>
    <select aria-label="Select game profile" className={input} value={selected?.id ?? ''}
      onChange={e => select(games.find(g => g.id === e.target.value) ?? null)}>
      {!games.length && <option value="">No games in library</option>}
      {games.map(g => <option key={g.id} value={g.id}>{g.title} · {g.platform}</option>)}
    </select>
    {!isTauri() && <p>Profiles are available in the desktop app.</p>}
    {message && <p role="status" className="text-sm text-amber-300">{message}</p>}
    {selected && profile && <>
      <section className={panel}>
        <h3 className="font-bold text-white">{selected.title} · Settings</h3>
        <label className="block text-sm text-neutral-300">Power preset
          <select className={`mt-1 block ${input}`} value={profile.power_preset_id ?? ''}
            onChange={e => update('power_preset_id', e.target.value || null)}>
            <option value="">Choose preset</option>
            {presets.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="text-sm text-neutral-300"><input type="checkbox" checked={profile.apply_power_on_launch}
          onChange={e => update('apply_power_on_launch', e.target.checked)} /> Apply preset on launch and restore after verified exit</label>
        <p className="text-xs text-neutral-400">Unverified store handoffs may require manual restoration in Gaming Session or Performance.</p>
        <div className="flex flex-wrap gap-3">
          <label className="text-sm">HUD position<select className={`mt-1 block ${input}`} value={profile.hud_corner} onChange={e => update('hud_corner', e.target.value)}>
            {['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(c => <option key={c}>{c}</option>)}
          </select></label>
          <label className="text-sm">HUD size<select className={`mt-1 block ${input}`} value={profile.hud_scale} onChange={e => update('hud_scale', Number(e.target.value))}>
            {[75, 100, 125, 150].map(n => <option key={n} value={n}>{n}%</option>)}
          </select></label>
          <label className="text-sm">Recording quality<select className={`mt-1 block ${input}`} value={profile.recording_quality} onChange={e => update('recording_quality', e.target.value as GameProfile['recording_quality'])}>
            {['balanced', 'high', 'ultra'].map(q => <option key={q}>{q}</option>)}
          </select></label>
        </div>
        <label className="text-sm"><input type="checkbox" checked={profile.recording_microphone} onChange={e => update('recording_microphone', e.target.checked)} /> Include microphone in recordings</label>
        <label className="block text-sm">Launch arguments, one per line
          <textarea className={`mt-1 block w-full ${input}`} disabled={!direct} value={args} onChange={e => setArgs(e.target.value)} rows={3} />
        </label>
        {!direct && <p className="text-xs text-neutral-400">Store handoffs do not support direct launch arguments.</p>}
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy} onClick={() => void save()}>Save profile</button>
          <button className={button} disabled={busy || !selected.is_installed} onClick={() => void play()}>Launch saved profile</button>
          <button className={button} onClick={() => void toggleHud()}>{hudOpen ? 'Close HUD' : 'Open saved HUD'}</button>
        </div>
        <p className="text-xs text-neutral-400">Save changes before launching or opening the HUD.</p>
      </section>
      <section className={panel}>
        <h3 className="font-bold text-white">Playtime history</h3>
        {!history.length && <p className="text-sm text-neutral-400">No verified completed sessions.</p>}
        {history.slice(0, 10).map(s => <p key={s.id} className="text-sm text-neutral-300">{s.started_at} · {Math.floor(s.playtime_seconds / 60)}m {s.playtime_seconds % 60}s</p>)}
      </section>
      <section className={panel}>
        <h3 className="font-bold text-white">FPS benchmarks</h3>
        {!reports.length && <p className="text-sm text-neutral-400">No saved benchmarks.</p>}
        {reports.slice(0, 10).map(b => <p key={b.session_id} className="text-sm text-neutral-300">{b.created_at} · {fmt(b.metrics.average_fps)} FPS average · {fmt(b.metrics.low_1_percent)} FPS 1% low · {b.metrics.stutter_count} stutters</p>)}
      </section>
    </>}
  </div>;
}
