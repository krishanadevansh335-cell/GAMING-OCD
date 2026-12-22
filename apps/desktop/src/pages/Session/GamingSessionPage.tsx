import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useGameStore } from '../../stores/useGameStore';
import { useRecordingStore } from '../../stores/useRecordingStore';
import { mediaService, type Metrics, type GpuSample, type ObsOverview } from '../../services/mediaService';
import { readAudioPreferences, saveAudioPreferences } from '../../services/audioPreferences';
import { claimSessionPreset, finishSessionPreset, useSessionPreset } from '../../services/sessionPreset';
import { describeLaunchOutcome } from '../../services/libraryModel.mjs';
import type { GameProfile } from '../Profiles/GameProfilesPage';

interface Frames { pid: number | null; fps: number | null; frametime_ms: number | null; low_1_percent: number | null; samples: number; error: string | null }
interface Benchmark { game_id: string; title: string; created_at: string; metrics: Frames & { average_fps: number | null; stutter_count: number } }
interface PresetState { pending_recovery: unknown | null }
const fmt = (n: number | null | undefined, unit = '') => n == null ? '—' : `${n.toFixed(1)}${unit}`;
const button = 'rounded-lg border border-neutral-700 px-3 py-2 text-sm text-neutral-200 hover:border-emerald-600 disabled:opacity-40';
const panel = 'space-y-3 rounded-xl border border-neutral-800 bg-neutral-900/50 p-5';

export function GamingSessionPage() {
  const games = useGameStore(s => s.games);
  const active = useGameStore(s => s.activeSession);
  const launch = useGameStore(s => s.launchCurrentGame);
  const navigate = useGameStore(s => s.setActiveTab);
  const sessions = useGameStore(s => s.sessions);
  const recording = useRecordingStore();
  const preset = useSessionPreset();
  const [selected, setSelected] = useState('');
  const [frames, setFrames] = useState<Frames | null>(null);
  const [system, setSystem] = useState<Metrics | null>(null);
  const [gpu, setGpu] = useState<GpuSample | null>(null);
  const [history, setHistory] = useState<Benchmark[]>([]);
  const [quality, setQuality] = useState<'balanced' | 'high' | 'ultra'>('high');
  const [mic, setMic] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [obs, setObs] = useState<ObsOverview | null>(null);
  const [obsBusy, setObsBusy] = useState(false);
  const [obsMessage, setObsMessage] = useState('');
  const [confirmPreset, setConfirmPreset] = useState(false);
  const [hudOpen, setHudOpen] = useState(false);
  const [gameProfile, setGameProfile] = useState<GameProfile | null>(null);
  const [audioPrefs, setAudioPrefs] = useState(readAudioPreferences);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioMessage, setAudioMessage] = useState('');
  const installed = games.filter(g => g.is_installed && g.launch_action.kind !== 'unsupported');
  const chosen = installed.find(g => g.id === selected) ?? installed[0];
  const runningId = active?.status === 'running' ? active.game_id : null;
  const recent = [...history].filter(h => h.game_id === (runningId ?? chosen?.id))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  const lastSession = sessions.find(s => s.game_id === (runningId ?? chosen?.id) && s.status === 'exited');

  useEffect(() => {
    if (!isTauri()) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const results = await Promise.allSettled([
        invoke<Frames>('get_frame_stats'), mediaService.metrics(), mediaService.gpuMetrics(),
      ]);
      if (stopped) return;
      if (results[0].status === 'fulfilled') setFrames(results[0].value as Frames);
      if (results[1].status === 'fulfilled') setSystem(results[1].value as Metrics);
      setGpu(results[2].status === 'fulfilled' ? (results[2].value as GpuSample[])[0] ?? null : null);
      timer = setTimeout(poll, 2000);
    }
    void poll();
    void invoke<boolean>('is_performance_hud_open').then(setHudOpen).catch(() => {});
    return () => { stopped = true; clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (isTauri()) void invoke<Benchmark[]>('get_benchmark_history').then(setHistory).catch(e => setMessage(String(e)));
  }, [active, sessions]);

  useEffect(() => {
    setGameProfile(null);
    if (!chosen || !isTauri()) return;
    let cancelled = false;
    void invoke<GameProfile>('get_game_profile', { id: chosen.id }).then(p => {
      if (!cancelled) {
        setGameProfile(p); setQuality(p.recording_quality); setMic(p.recording_microphone);
      }
    }).catch(e => { if (!cancelled) setMessage(String(e)); });
    return () => { cancelled = true; };
  }, [chosen?.id]);

  async function launchSelected(withPreset: boolean) {
    if (!chosen) return;
    setBusy(true); setMessage(''); setConfirmPreset(false);
    let claimed = false;
    try {
      if (withPreset) {
        const state = await invoke<PresetState>('get_game_mode_presets_state');
        if (state.pending_recovery || useSessionPreset.getState().owner) throw new Error('Restore the existing preset first in Performance.');
        const result = await invoke<{ applied: boolean; message: string }>('apply_game_mode_preset', { presetId: 'gaming' });
        if (!result.applied) throw new Error(result.message);
        claimSessionPreset(chosen.id); claimed = true;
      }
      const result = await launch(chosen.id, withPreset);
      setMessage(describeLaunchOutcome(result));
      if (result.status === 'failed' && claimed) await finishSessionPreset(chosen.id);
    } catch (e) {
      setMessage(String(e));
      if (claimed) await finishSessionPreset(chosen.id);
    } finally { setBusy(false); }
  }

  async function toggleHud() {
    try { setHudOpen(await invoke<boolean>('toggle_performance_hud', { corner: gameProfile?.hud_corner ?? 'top-right', scale: gameProfile?.hud_scale ?? 100 })); }
    catch (e) { setMessage(String(e)); }
  }
  async function connectObs() {
    setObsBusy(true); setObsMessage('');
    try { setObs(await mediaService.obsOverview(4455, '')); }
    catch (e) { setObs(null); setObsMessage(String(e)); }
    finally { setObsBusy(false); }
  }
  async function obsAction(action: 'start_record' | 'stop_record' | 'start_stream' | 'stop_stream') {
    setObsBusy(true);
    try { await mediaService.obsControl(action, 4455, ''); await connectObs(); }
    catch (e) { setObsMessage(String(e)); }
    finally { setObsBusy(false); }
  }
  async function enableAudioDevices() {
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Audio devices are unavailable.');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      setDevices(await navigator.mediaDevices.enumerateDevices());
      setAudioMessage('Audio devices loaded.');
    } catch (error) { setAudioMessage(String(error)); }
  }
  function selectAudio(kind: 'input' | 'output', id: string) {
    const next = { ...audioPrefs, [kind]: id };
    saveAudioPreferences(next); setAudioPrefs(next);
  }
  return <div className="gcc-content-page space-y-5">
    <header className="gcc-page-header"><h2 className="text-2xl font-bold text-white">Gaming Session</h2>
      <p className="text-sm text-neutral-400">Your game, performance and studio controls in one place.</p></header>
    <section className={panel}>
      <h3 className="font-bold text-white">Session controls</h3>
      <p className="text-sm text-neutral-400">{active ? describeLaunchOutcome(active) : 'No active GCC session.'}</p>
      <select aria-label="Choose game" value={chosen?.id ?? ''} onChange={e => { setSelected(e.target.value); setConfirmPreset(false); }} className="rounded bg-neutral-950 p-2">
        {!installed.length && <option value="">No installed games</option>}
        {installed.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
      </select>
      <div className="flex flex-wrap gap-2">
        <button className={button} disabled={!chosen || busy || !isTauri()} onClick={() => void launchSelected(false)}>Launch game</button>
        <button className={button} disabled={!chosen || busy || !isTauri() || !!preset.owner} onClick={() => setConfirmPreset(!confirmPreset)}>Launch with Gaming preset</button>
        {preset.owner && <button className={button} onClick={() => void finishSessionPreset(preset.owner!)}>Restore power plan</button>}
      </div>
      {confirmPreset && <div className="space-y-2 text-sm text-neutral-300">
        <p>Apply the available Gaming power plan and launch? GCC restores the previous plan when a verified game exits. Unverified store handoffs may require manual restore.</p>
        <button className={button} onClick={() => void launchSelected(true)}>Confirm and launch</button>{' '}
        <button className={button} onClick={() => setConfirmPreset(false)}>Cancel</button>
      </div>}
      {(message || preset.error) && <p role="status" className="text-sm text-amber-300">{message} {preset.error}</p>}
    </section>
    <section className={panel}>
      <h3 className="font-bold text-white">Live performance</h3>
      <div className="grid grid-cols-2 gap-3 text-sm text-neutral-300 md:grid-cols-3">
        <p>FPS · {fmt(frames?.fps)}</p><p>Frametime · {fmt(frames?.frametime_ms, ' ms')}</p>
        <p>1% low · {fmt(frames?.low_1_percent)}</p><p>CPU · {fmt(system?.cpu_percent, '%')}</p>
        <p>GPU · {fmt(gpu?.utilization_percent, '%')}</p><p>RAM · {system ? `${(system.ram_used_mb / 1024).toFixed(1)} GB` : '—'}</p>
      </div>
      {!frames?.samples && <p className="text-xs text-neutral-400">{frames?.error || 'Waiting for a supported frame capture.'}</p>}
      <button className={button} disabled={!isTauri()} onClick={() => void toggleHud()}>{hudOpen ? 'Close HUD' : 'Open HUD'}</button>{' '}
      <button className={button} onClick={() => navigate('performance')}>Performance settings</button>
    </section>
    <section className={panel}>
      <h3 className="font-bold text-white">Recording and streaming</h3>
      <div className="flex flex-wrap items-center gap-3">
        <select aria-label="Recording quality" value={quality} disabled={recording.recording || recording.busy} onChange={e => setQuality(e.target.value as typeof quality)} className="rounded bg-neutral-950 p-2">
          {['balanced', 'high', 'ultra'].map(q => <option key={q}>{q}</option>)}
        </select>
        <label className="text-sm"><input type="checkbox" checked={mic} disabled={recording.recording || recording.busy} onChange={e => setMic(e.target.checked)} /> Include microphone</label>
        <button className={button} disabled={recording.busy || !isTauri()} onClick={() => recording.recording ? recording.stop() : void recording.start(quality, mic)}>
          {recording.recording ? 'Stop and save' : 'Record with GCC'}
        </button>
      </div>
      {recording.message && <p role="status" className="text-sm text-neutral-400">{recording.message}</p>}
      {recording.path && <p className="break-all text-xs text-neutral-400">{recording.path}</p>}
      <button className={button} disabled={obsBusy || !isTauri()} onClick={() => void connectObs()}>Connect to OBS</button>{' '}
      <button className={button} onClick={() => navigate('streaming')}>OBS settings</button>
      {obs && <div className="flex flex-wrap gap-2">
        <button className={button} disabled={obsBusy} onClick={() => void obsAction(obs.recording_active ? 'stop_record' : 'start_record')}>{obs.recording_active ? 'Stop OBS recording' : 'Start OBS recording'}</button>
        <button className={button} disabled={obsBusy} onClick={() => void obsAction(obs.streaming_active ? 'stop_stream' : 'start_stream')}>{obs.streaming_active ? 'Stop OBS stream' : 'Start OBS stream'}</button>
      </div>}
      {obsMessage && <p role="status" className="text-sm text-amber-300">{obsMessage}</p>}
      <p className="text-xs text-neutral-400">OBS uses local port 4455 and the saved password. Configure other ports in Streaming.</p>
    </section>
    <section className={panel}>
      <h3 className="font-bold text-white">Audio and session summary</h3>
      <button className={button} onClick={() => void enableAudioDevices()}>Load audio devices</button>
      <div className="flex flex-wrap gap-3">
        {(['input', 'output'] as const).map(kind => <label key={kind} className="text-sm text-neutral-300">
          {kind === 'input' ? 'Microphone' : 'Output'}
          <select className="mt-1 block rounded bg-neutral-950 p-2" value={audioPrefs[kind]} onChange={e => selectAudio(kind, e.target.value)}>
            <option value="">System default</option>
            {devices.filter(d => d.kind === (kind === 'input' ? 'audioinput' : 'audiooutput')).map((d, i) =>
              <option key={d.deviceId} value={d.deviceId}>{d.label || `Device ${i + 1}`}</option>)}
          </select>
        </label>)}
      </div>
      {audioMessage && <p role="status" className="text-xs text-neutral-400">{audioMessage}</p>}
      <button className={button} onClick={() => navigate('audio')}>Audio settings</button>
      <p className="text-sm text-neutral-300">Last recorded playtime · {lastSession ? `${Math.floor(lastSession.playtime_seconds / 60)}m ${lastSession.playtime_seconds % 60}s` : '—'}</p>
      <p className="text-sm text-neutral-300">Latest saved benchmark · {recent ? `${fmt(recent.metrics.average_fps)} FPS average · ${fmt(recent.metrics.low_1_percent)} FPS 1% low · ${recent.metrics.stutter_count} stutters` : '—'}</p>
      <p className="text-xs text-neutral-400">Store handoffs count only after the game process is verified.</p>
    </section>
  </div>;
}
