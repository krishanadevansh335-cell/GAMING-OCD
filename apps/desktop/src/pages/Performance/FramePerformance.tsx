import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useGameStore } from '../../stores/useGameStore';
import { previousGameBenchmark } from '../../services/performanceReports.mjs';

interface CaptureEngineStatus {
  available: boolean;
  source: string;
  version: string | null;
  path: string | null;
  etw_permission_state: 'granted' | 'denied' | 'unknown' | 'unsupported';
  is_elevated: boolean;
  in_performance_log_users: boolean;
  setup_guidance: string | null;
  etw_note: string;
}

interface FrameStats {
  pid: number | null;
  manual: boolean;
  stream_rows: number;
  target_rows: number;
  fps: number | null;
  displayed_fps: number | null;
  average_fps: number | null;
  low_1_percent: number | null;
  low_0_1_percent: number | null;
  frametime_ms: number | null;
  displayed_frametime_ms: number | null;
  stutter_count: number;
  recent_frametimes_ms: number[];
  samples: number;
  error: string | null;
}

interface Benchmark {
  session_id: string;
  game_id: string;
  title: string;
  created_at: string;
  metrics: FrameStats;
}

function FrametimeGraph({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const width = 420;
  const height = 72;
  const maxMs = Math.max(33.4, ...values);
  const points = values
    .map((ms, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - (Math.min(ms, maxMs) / maxMs) * (height - 8) - 4;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const line16 = height - (16.67 / maxMs) * (height - 8) - 4;

  return (
    <div className="rounded-lg border border-neutral-800 bg-neutral-950/70 p-3">
      <div className="mb-1 flex items-center justify-between text-xs text-neutral-400">
        <span>Presented frametime (last {values.length} frames)</span>
        <span>Max {maxMs.toFixed(1)} ms · 60 FPS guide 16.7 ms</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="h-20 w-full" role="img" aria-label="Frametime graph">
        <line x1="0" y1={line16} x2={width} y2={line16} stroke="#334155" strokeDasharray="4 4" strokeWidth="1" />
        <polyline fill="none" stroke="#22d3ee" strokeWidth="1.5" points={points} />
      </svg>
    </div>
  );
}

export function FramePerformance() {
  const session = useGameStore(state => state.activeSession);
  const pid = session?.status === 'running' ? session.process.pid : null;
  const [engine, setEngine] = useState<CaptureEngineStatus | null>(null);
  const [stats, setStats] = useState<FrameStats | null>(null);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<Benchmark[]>([]);
  const [gameFilter, setGameFilter] = useState('');
  const [targets, setTargets] = useState<[number, string][]>([]);
  const [target, setTarget] = useState('');
  const [actionError, setActionError] = useState('');

  async function refreshTargets() {
    try {
      setTargets(await invoke<[number, string][]>('list_frame_targets'));
      setActionError('');
    } catch (e) { setActionError(String(e)); }
  }

  async function attach() {
    try {
      setActionError('');
      await invoke('attach_frame_capture', { pid: Number(target) });
    } catch (e) { setActionError(String(e)); }
  }

  async function stopManual() {
    try {
      setActionError('');
      await invoke('stop_manual_frame_capture');
    } catch (e) { setActionError(String(e)); }
  }

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    invoke<CaptureEngineStatus>('get_frame_capture_status')
      .then(status => { if (!cancelled) setEngine(status); })
      .catch(e => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function monitor() {
      try {
        const next = await invoke<FrameStats>('get_frame_stats');
        if (cancelled) return;
        setStats(next);
        setError(next.error ?? '');
      } catch (e) { if (!cancelled) setError(String(e)); }
      if (!cancelled) timer = setTimeout(monitor, 1000);
    }
    void monitor();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    invoke<Benchmark[]>('get_benchmark_history').then(setHistory).catch(e => setError(String(e)));
  }, [pid]);

  const format = (value: number | null | undefined) => value == null ? '—' : value.toFixed(1);
  const engineReady = (engine?.available ?? false) && engine?.etw_permission_state !== 'denied';
  const engineLabel = !isTauri()
    ? 'Desktop only'
    : !engine
      ? 'Checking built-in engine…'
      : !engine.available
        ? 'Built-in PresentMon unavailable'
        : engine.etw_permission_state === 'denied'
          ? 'ETW permission required'
          : engine.etw_permission_state === 'granted'
            ? `PresentMon${engine.version ? ` v${engine.version}` : ''} · ETW ready`
            : `Built-in PresentMon${engine.version ? ` v${engine.version}` : ''} (${engine.source})`;

  return (
    <section className="space-y-3 rounded-xl border border-neutral-800 bg-neutral-900/50 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-bold text-white">FPS and frametime</h3>
        <span className={`rounded-full border px-2.5 py-0.5 text-xs ${engineReady ? 'border-emerald-800 bg-emerald-950/40 text-emerald-300' : 'border-neutral-700 bg-neutral-900 text-neutral-400'}`}>
          {engineLabel}
        </span>
      </div>
      <p className="text-sm text-neutral-400">
        Self-contained Windows ETW capture for the verified game process. No separate PresentMon install or path setup is required.
      </p>
      <p className="text-xs text-neutral-400">{stats?.pid
        ? `Capturing process ${stats.pid}`
        : pid ? `Game process ${pid} detected. Waiting for capture.` : 'Launch a game through GCC to begin capture.'}</p>
      {engine?.etw_note && <p className="text-xs text-neutral-500">{engine.etw_note}</p>}
      {engine?.etw_permission_state === 'denied' && engine.setup_guidance && (
        <div role="status" className="rounded-lg border border-amber-800/60 bg-amber-950/30 p-3 text-xs text-amber-200">
          <p className="font-semibold">Administrator-authorized ETW setup (one-time)</p>
          <p className="mt-1">{engine.setup_guidance}</p>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      {isTauri() && !stats?.pid && <div className="space-y-2 rounded-lg border border-neutral-700 p-3">
        <p className="text-sm text-neutral-300">Already playing? Select the game’s rendering process to capture FPS.</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void refreshTargets()} className="rounded border border-neutral-700 px-3 py-1 text-sm">Refresh processes</button>
          <select aria-label="Game process" value={target} onChange={e => setTarget(e.target.value)} className="rounded bg-neutral-950 p-2 text-sm">
            <option value="">Select process</option>
            {targets.map(([id, name]) => <option key={id} value={id}>{name} (PID {id})</option>)}
          </select>
          <button disabled={!target} onClick={() => void attach()} className="rounded border border-emerald-700 px-3 py-1 text-sm disabled:opacity-40">Start capture</button>
        </div>
        <p className="text-xs text-neutral-400">Manual captures show live metrics without saving a game benchmark.</p>
      </div>}
      {stats?.manual && stats.pid && <button onClick={() => void stopManual()} className="rounded border border-neutral-700 px-3 py-1 text-sm">Stop manual capture</button>}
      {actionError && <p role="alert" className="text-sm text-rose-300">{actionError}</p>}
      <>
          {(!stats || stats.samples === 0) && <p role="status" className="rounded-lg border border-neutral-700 bg-neutral-950/50 p-3 text-sm text-neutral-300">
            {stats?.pid
              ? stats.target_rows > 0
                ? `Received ${stats.target_rows} game rows, but no valid frame intervals yet.`
                : stats.stream_rows > 0
                  ? `PresentMon received ${stats.stream_rows} rows from other processes and none from the selected game.`
                  : 'Waiting for PresentMon frame events.'
              : 'No live frame data yet.'}
          </p>}
          <div className="grid grid-cols-2 gap-3 text-sm text-neutral-300 md:grid-cols-4">
            <p>Presented FPS · {format(stats?.fps)}</p>
            <p>Displayed FPS · {format(stats?.displayed_fps)}</p>
            <p>Frame time · {format(stats?.frametime_ms)} ms</p>
            <p>Average FPS · {format(stats?.average_fps)}</p>
            <p>1% low · {format(stats?.low_1_percent)}</p>
            <p>0.1% low · {format(stats?.low_0_1_percent)}</p>
            <p>Stutters · {stats?.samples ? stats.stutter_count : '—'}</p>
            <p>Frames · {stats?.samples ?? 0}</p>
          </div>
          {stats && <FrametimeGraph values={stats.recent_frametimes_ms} />}
      </>
      <p className="text-xs text-neutral-500">
        Presented FPS reflects application Present calls on one swap chain; Displayed FPS excludes dropped frames when PresentMon reports display timing. Stutters count frames slower than max(33.3 ms, 2× median). Capture stops when the game closes.
      </p>
      <div className="space-y-2 border-t border-neutral-800 pt-3">
        <h4 className="font-semibold text-white">Benchmark history</h4>
        <p className="text-xs text-neutral-400">Saved statistics cover the last 6,000 frames of each capture.</p>
        {history.length === 0 && <p className="text-sm text-neutral-400">No completed benchmarks yet.</p>}
        {history.length > 0 && <select value={gameFilter} onChange={e => setGameFilter(e.target.value)} className="rounded bg-neutral-950 p-2 text-sm">
          <option value="">All games</option>
          {[...new Map(history.map(item => [item.game_id, item.title])).entries()].map(([id, title]) => <option key={id} value={id}>{title}</option>)}
        </select>}
        {gameFilter && (() => {
          const sessions = history.filter(item => item.game_id === gameFilter)
            .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
          const latest = sessions[0];
          if (!latest) return null;
          const best = Math.max(...sessions.map(item => item.metrics.average_fps ?? 0));
          return <div className="rounded-lg border border-emerald-900/60 p-3 text-sm text-neutral-300">
            <h5 className="font-semibold text-white">{latest.title} · Performance report</h5>
            <p>{sessions.length} saved captures · Latest {format(latest.metrics.average_fps)} FPS · Best average {best > 0 ? format(best) : '—'} FPS</p>
            <p>Latest 1% low {format(latest.metrics.low_1_percent)} FPS · {latest.metrics.stutter_count} stutters</p>
          </div>;
        })()}
        {[...history].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).filter(item => !gameFilter || item.game_id === gameFilter).map(item => <div key={item.session_id} className="rounded bg-neutral-950/70 p-3 text-sm text-neutral-300">
          <p className="font-semibold">{item.title} · {item.created_at}</p>
          <p>Average {format(item.metrics.average_fps)} FPS · 1% low {format(item.metrics.low_1_percent)} · 0.1% low {format(item.metrics.low_0_1_percent)} · {item.metrics.stutter_count} stutters</p>
          {(() => {
            const baseline = previousGameBenchmark(history, item)?.metrics.average_fps;
            const average = item.metrics.average_fps;
            if (baseline == null || average == null) return null;
            const delta = average - baseline;
            return <p className="text-xs text-neutral-400">{delta >= 0 ? '+' : ''}{delta.toFixed(1)} FPS versus previous session for this game</p>;
          })()}
        </div>)}
      </div>
    </section>
  );
}
