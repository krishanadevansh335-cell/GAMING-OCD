import { useEffect, useState } from 'react';
import { Activity, Cpu, Gauge, Headphones, MemoryStick, Monitor, Play, Radio, RotateCcw, Video, Zap } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { useGameStore } from '../../stores/useGameStore';
import { useRecordingStore } from '../../stores/useRecordingStore';
import { mediaService, type Metrics, type GpuSample, type ObsOverview } from '../../services/mediaService';
import { readAudioPreferences, saveAudioPreferences } from '../../services/audioPreferences';
import { claimSessionPreset, finishSessionPreset, useSessionPreset } from '../../services/sessionPreset';
import { describeLaunchOutcome } from '../../services/libraryModel.mjs';
import { selectSessionGame, latestCompletedSession } from '../../services/sessionHubModel.mjs';
import type { GameProfile } from '../Profiles/GameProfilesPage';

interface Frames { pid: number | null; fps: number | null; frametime_ms: number | null; low_1_percent: number | null; samples: number; error: string | null }
interface Benchmark { game_id: string; title: string; created_at: string; metrics: Frames & { average_fps: number | null; stutter_count: number } }
interface PresetState { pending_recovery: unknown | null }
const fmt = (n: number | null | undefined, unit = '') => n == null ? '—' : `${n.toFixed(1)}${unit}`;

export function GamingSessionPage({ embedded = false }: { embedded?: boolean }) {
  const games = useGameStore(s => s.games);
  const active = useGameStore(s => s.activeSession);
  const launch = useGameStore(s => s.launchCurrentGame);
  const navigate = useGameStore(s => s.setActiveTab);
  const selectGame = useGameStore(s => s.setSelectedGame);
  const sessions = useGameStore(s => s.sessions);
  const recording = useRecordingStore();
  const preset = useSessionPreset();
  const selectedGame = useGameStore(s => s.selectedGame);
  const [selected, setSelected] = useState(selectedGame?.id ?? '');
  const [frames, setFrames] = useState<Frames | null>(null);
  const [system, setSystem] = useState<Metrics | null>(null);
  const [gpu, setGpu] = useState<GpuSample | null>(null);
  const [history, setHistory] = useState<Benchmark[]>([]);
  const [quality, setQuality] = useState<'balanced' | 'high' | 'ultra'>('high');
  const [mic, setMic] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [obs, setObs] = useState<ObsOverview | null>(null);
  const [obsConn, setObsConn] = useState({ host: '127.0.0.1', port: 4455 });
  const [obsBusy, setObsBusy] = useState(false);
  const [obsMessage, setObsMessage] = useState('');
  const [confirmPreset, setConfirmPreset] = useState(false);
  const [hudOpen, setHudOpen] = useState(false);
  const [gameProfile, setGameProfile] = useState<GameProfile | null>(null);
  const [audioPrefs, setAudioPrefs] = useState(readAudioPreferences);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioMessage, setAudioMessage] = useState('');
  const installed = games.filter(g => g.is_installed && g.launch_action.kind !== 'unsupported');
  const runningId = active?.status === 'running' ? active.game_id : null;
  const chosen = embedded
    ? (games.find(g => g.id === (runningId ?? selectedGame?.id)) ?? null)
    : selectSessionGame(games, selected, runningId);
  const recent = [...history]
    .filter(h => h.game_id === (runningId ?? chosen?.id))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];
  const lastSession = latestCompletedSession(sessions, runningId ?? chosen?.id);

  useEffect(() => {
    if (runningId) setSelected(runningId);
  }, [runningId]);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    void mediaService.obsConnection().then(async conn => {
      if (cancelled) return;
      setObsConn(conn);
      if (!await mediaService.obsHasPassword(conn.host, conn.port)) return;
      const overview = await mediaService.obsOverview(conn.port, '', conn.host);
      if (!cancelled) { setObs(overview); setObsMessage(''); }
    }).catch(error => { if (!cancelled) setObsMessage(String(error)); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const results = await Promise.allSettled([
        invoke<Frames>('get_frame_stats'),
        mediaService.metrics(),
        mediaService.gpuMetrics(),
      ]);
      if (stopped) return;
      if (results[0].status === 'fulfilled') setFrames(results[0].value as Frames);
      if (results[1].status === 'fulfilled') setSystem(results[1].value as Metrics);
      setGpu(results[2].status === 'fulfilled' ? (results[2].value as GpuSample[])[0] ?? null : null);
      timer = setTimeout(poll, 2000);
    }
    void poll();
    void invoke<boolean>('is_performance_hud_open').then(setHudOpen).catch(() => {});
    void mediaService.obsConnection().then(setObsConn).catch(() => {});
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
      if (!cancelled) { setGameProfile(p); setQuality(p.recording_quality); setMic(p.recording_microphone); }
    }).catch(e => { if (!cancelled) setMessage(String(e)); });
    return () => { cancelled = true; };
  }, [chosen?.id]);

  async function launchSelected(withPreset: boolean) {
    if (!chosen) return;
    setBusy(true);
    setMessage('');
    setConfirmPreset(false);
    let claimed = false;
    try {
      if (withPreset) {
        const state = await invoke<PresetState>('get_game_mode_presets_state');
        if (state.pending_recovery || useSessionPreset.getState().owner) {
          throw new Error('Restore the existing preset first in Performance.');
        }
        const result = await invoke<{ applied: boolean; message: string }>('apply_game_mode_preset', { presetId: 'gaming' });
        if (!result.applied) throw new Error(result.message);
        claimSessionPreset(chosen.id);
        claimed = true;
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
    try {
      setHudOpen(await invoke<boolean>('toggle_performance_hud', {
        corner: gameProfile?.hud_corner ?? 'top-right',
        scale: gameProfile?.hud_scale ?? 100,
      }));
    } catch (e) { setMessage(String(e)); }
  }

  async function connectObs() {
    setObsBusy(true);
    setObsMessage('');
    try {
      const conn = await mediaService.obsConnection().catch(() => obsConn);
      setObsConn(conn);
      setObs(await mediaService.obsOverview(conn.port, '', conn.host));
    }
    catch (e) { setObs(null); setObsMessage(String(e)); }
    finally { setObsBusy(false); }
  }

  async function obsAction(action: 'start_record' | 'stop_record' | 'start_stream' | 'stop_stream') {
    setObsBusy(true);
    try {
      const conn = await mediaService.obsConnection().catch(() => obsConn);
      setObsConn(conn);
      await mediaService.obsControl(action, conn.port, '', undefined, conn.host);
      setObs(await mediaService.obsOverview(conn.port, '', conn.host));
      setObsMessage('');
    }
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
    saveAudioPreferences(next);
    setAudioPrefs(next);
  }

  return (
    <div className="gcc-content-page">
      {!embedded && <header className="gcc-page-header">
        <h2>Gaming Session</h2>
        <p>Launch games, monitor live telemetry, control recording/OBS, and configure audio in one command deck.</p>
      </header>}

      <section className="gcc-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Play size={17} className="text-emerald-400" />
            <h3 className="text-base font-bold text-white">Session status</h3>
          </div>
          <span className={`gcc-pill ${active?.status === 'running' ? 'gcc-pill-emerald' : 'gcc-pill-slate'}`}>
            {active ? active.status.replace('_', ' ') : 'Standby'}
          </span>
        </div>

        <p className="text-sm text-neutral-400">{active ? describeLaunchOutcome(active) : 'No active GCC session.'}</p>
        {!embedded && gameProfile && chosen && (
          <div className="gcc-card-subtle grid gap-2 text-xs text-neutral-400 sm:grid-cols-3">
            <span>Profile · {chosen.title}</span>
            <span>Power preset · {gameProfile.apply_power_on_launch ? gameProfile.power_preset_id ?? 'Default' : 'Unchanged'}</span>
            <span>Recording · {gameProfile.recording_quality} · mic {gameProfile.recording_microphone ? 'included' : 'off'}</span>
          </div>
        )}

        <div className="flex flex-wrap items-end gap-3">
          {!embedded && <label className="min-w-[220px] flex-1 space-y-1 text-xs font-medium text-neutral-400">
            Game to launch
            <select
              aria-label="Choose game"
              value={chosen?.id ?? ''}
              disabled={!!runningId}
              onChange={e => { setSelected(e.target.value); selectGame(games.find(g => g.id === e.target.value) ?? null); setConfirmPreset(false); }}
              className="gcc-control"
            >
              {!installed.length && <option value="">No installed games</option>}
              {installed.map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
            </select>
          </label>}
          {!embedded && <button className="gcc-btn gcc-btn-primary" disabled={!chosen || busy || !isTauri()} onClick={() => void launchSelected(false)}>
            <Play size={15} /> Launch game
          </button>}
          <button className="gcc-btn" disabled={!chosen?.is_installed || busy || !isTauri() || !!preset.owner} onClick={() => setConfirmPreset(!confirmPreset)}>
            <Zap size={15} /> Launch with Gaming preset
          </button>
          {!embedded && <button className="gcc-btn" disabled={!chosen} onClick={() => { if (chosen) { selectGame(chosen); navigate('profiles'); } }}>
            Game profile
          </button>}
          {preset.owner && (
            <button className="gcc-btn gcc-btn-amber" onClick={() => void finishSessionPreset(preset.owner!)}>
              <RotateCcw size={14} /> Restore power plan
            </button>
          )}
        </div>

        {confirmPreset && (
          <div className="gcc-alert gcc-alert-warn flex-col gap-3">
            <p>Apply the available Gaming power plan and launch? Onyx restores the previous plan when a verified game exits. Unverified store handoffs may require manual restore.</p>
            <div className="flex flex-wrap gap-2">
              <button className="gcc-btn gcc-btn-primary" onClick={() => void launchSelected(true)}>Confirm and launch</button>
              <button className="gcc-btn" onClick={() => setConfirmPreset(false)}>Cancel</button>
            </div>
          </div>
        )}
        {(message || preset.error) && <p role="status" className="gcc-alert gcc-alert-warn">{message} {preset.error}</p>}
      </section>

      <section className="gcc-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-bold text-white"><Activity size={17} className="text-emerald-400" /> Live telemetry</h3>
          <div className="flex flex-wrap gap-2">
            <button className="gcc-btn" disabled={!isTauri()} onClick={() => void toggleHud()}>
              <Monitor size={14} /> {hudOpen ? 'Close HUD' : 'Open HUD'}
            </button>
            <button className="gcc-btn" onClick={() => navigate('performance')}>Performance settings</button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="gcc-metric-tile"><span className="gcc-metric-label"><Gauge size={13} className="text-emerald-400" /> FPS</span><strong className="gcc-metric-value">{fmt(frames?.fps)}</strong></div>
          <div className="gcc-metric-tile"><span className="gcc-metric-label">Frametime</span><strong className="gcc-metric-value">{fmt(frames?.frametime_ms, ' ms')}</strong></div>
          <div className="gcc-metric-tile"><span className="gcc-metric-label">1% low</span><strong className="gcc-metric-value">{fmt(frames?.low_1_percent)}</strong></div>
          <div className="gcc-metric-tile"><span className="gcc-metric-label"><Cpu size={13} className="text-emerald-400" /> CPU</span><strong className="gcc-metric-value">{fmt(system?.cpu_percent, '%')}</strong></div>
          <div className="gcc-metric-tile"><span className="gcc-metric-label">GPU</span><strong className="gcc-metric-value">{fmt(gpu?.utilization_percent, '%')}</strong></div>
          <div className="gcc-metric-tile"><span className="gcc-metric-label"><MemoryStick size={13} className="text-emerald-400" /> RAM</span><strong className="gcc-metric-value">{system ? `${(system.ram_used_mb / 1024).toFixed(1)} GB` : '—'}</strong></div>
        </div>
        {!frames?.samples && (
          <p className="text-xs text-neutral-500">{frames?.error || 'Waiting for a supported frame capture.'}</p>
        )}
        {frames?.samples ? <p className="text-xs text-neutral-500">Frame capture process · PID {frames.pid ?? 'unknown'}</p> : null}
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="gcc-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-bold text-white"><Video size={17} className="text-emerald-400" /> Recording &amp; OBS</h3>
            <span className={`gcc-pill ${obs?.connected ? 'gcc-pill-emerald' : 'gcc-pill-slate'}`}>
              OBS {obs?.connected ? 'Connected' : 'Standby'}
            </span>
          </div>

          <div className="gcc-card-subtle space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Built-in recorder</p>
            <div className="flex flex-wrap items-center gap-2.5">
              <select aria-label="Recording quality" value={quality} disabled={recording.recording || recording.busy} onChange={e => setQuality(e.target.value as typeof quality)} className="gcc-control w-auto min-w-[130px]">
                <option value="balanced">Balanced</option>
                <option value="high">High</option>
                <option value="ultra">Ultra</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-neutral-300">
                <input type="checkbox" checked={mic} disabled={recording.recording || recording.busy} onChange={e => setMic(e.target.checked)} />
                Include mic
              </label>
              <button className={`gcc-btn ${recording.recording ? 'gcc-btn-danger' : 'gcc-btn-primary'}`} disabled={recording.busy || !isTauri()} onClick={() => recording.recording ? recording.stop() : void recording.start(quality, mic)}>
                {recording.recording ? 'Stop and save' : 'Record with Onyx'}
              </button>
            </div>
            {recording.message && <p role="status" className="text-xs text-neutral-300">{recording.message}</p>}
            {recording.path && <p className="break-all font-mono text-[11px] text-neutral-500">{recording.path}</p>}
            {recording.path && !recording.recording && !recording.busy && recording.message === 'Recording saved.' && (
              <button className="gcc-btn" onClick={() => void revealItemInDir(recording.path).catch(error => setMessage(String(error)))}>Show recording in folder</button>
            )}
          </div>

          <div className="gcc-card-subtle space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">OBS Studio ({obsConn.host}:{obsConn.port})</p>
              <div className="flex gap-2">
                <button className="gcc-btn" disabled={obsBusy || !isTauri()} onClick={() => void connectObs()}><Radio size={14} /> Connect</button>
                <button className="gcc-btn" onClick={() => navigate('streaming')}>Settings</button>
              </div>
            </div>
            {obs && (
              <div className="flex flex-wrap gap-2">
                <button className={`gcc-btn ${obs.recording_active ? 'gcc-btn-danger' : ''}`} disabled={obsBusy} onClick={() => void obsAction(obs.recording_active ? 'stop_record' : 'start_record')}>
                  {obs.recording_active ? 'Stop OBS recording' : 'Start OBS recording'}
                </button>
                <button className={`gcc-btn ${obs.streaming_active ? 'gcc-btn-danger' : ''}`} disabled={obsBusy} onClick={() => void obsAction(obs.streaming_active ? 'stop_stream' : 'start_stream')}>
                  {obs.streaming_active ? 'Stop OBS stream' : 'Start OBS stream'}
                </button>
              </div>
            )}
            {obsMessage && <p role="status" className="gcc-alert gcc-alert-warn">{obsMessage}</p>}
            <p className="text-xs text-neutral-500">Uses saved endpoint {obsConn.host}:{obsConn.port} and the OS keychain password.</p>
          </div>
        </section>

        <section className="gcc-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-bold text-white"><Headphones size={17} className="text-emerald-400" /> Audio &amp; summary</h3>
            <button className="gcc-btn" onClick={() => navigate('audio')}>Audio settings</button>
          </div>

          <div className="gcc-card-subtle space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Devices</p>
              <button className="gcc-btn py-1.5 text-xs" onClick={() => void enableAudioDevices()}>Load devices</button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {(['input', 'output'] as const).map(kind => (
                <label key={kind} className="space-y-1 text-xs text-neutral-400">
                  {kind === 'input' ? 'Microphone' : 'Output'}
                  <select className="gcc-control" value={audioPrefs[kind]} onChange={e => selectAudio(kind, e.target.value)}>
                    <option value="">System default</option>
                    {devices.filter(d => d.kind === (kind === 'input' ? 'audioinput' : 'audiooutput')).map((d, i) => (
                      <option key={d.deviceId} value={d.deviceId}>{d.label || `Device ${i + 1}`}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            {audioMessage && <p role="status" className="text-xs text-neutral-400">{audioMessage}</p>}
          </div>

          <div className="gcc-card-subtle">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-neutral-400">Session summary</p>
            <div className="gcc-kv-row text-xs">
              <span>Last recorded playtime</span>
              <strong>{lastSession ? `${Math.floor(lastSession.playtime_seconds / 60)}m ${lastSession.playtime_seconds % 60}s` : '—'}</strong>
            </div>
            <div className="gcc-kv-row text-xs">
              <span>Latest saved benchmark</span>
              <strong>{recent ? `${fmt(recent.metrics.average_fps)} avg · ${fmt(recent.metrics.low_1_percent)} 1% low · ${recent.metrics.stutter_count} stutters` : '—'}</strong>
            </div>
            <p className="mt-2 text-[11px] text-neutral-500">Store handoffs count only after the game process is verified.</p>
          </div>
        </section>
      </div>
    </div>
  );
}
