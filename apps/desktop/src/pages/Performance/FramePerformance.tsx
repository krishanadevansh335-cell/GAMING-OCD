import { useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, BarChart3, Gauge, RefreshCw } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useGameStore } from '../../stores/useGameStore';
import { previousGameBenchmark } from '../../services/performanceReports.mjs';
import { PanelState } from '../../components/PanelState';
import { TelemetryChart } from './TelemetryChart';
import { AnimatedNumber } from '../../components/motion/GccMotion';
import { BorderBeam, ShimmerButton, SpotlightCard, BlurFade } from '../../components/motion';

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
  automatic: boolean;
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
  const width = 480;
  const height = 84;
  const maxMs = Math.max(33.4, ...values);
  const points = values
    .map((ms, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - (Math.min(ms, maxMs) / maxMs) * (height - 10) - 5;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  const line16 = height - (16.67 / maxMs) * (height - 10) - 5;

  return (
    <div className="gcc-card-subtle">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-300">
        <span className="flex items-center gap-1.5 font-medium text-neutral-100">
          <Activity size={13} className="text-emerald-400" /> Presented frametime (last {values.length} frames)
        </span>
        <span className="font-mono text-[11px] text-neutral-400">Max {maxMs.toFixed(1)} ms · 60 FPS guide 16.7 ms</span>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} className="gcc-frametime-svg" role="img" aria-label="Frametime graph">
        <line x1="0" y1={line16} x2={width} y2={line16} stroke="rgba(255,255,255,0.22)" strokeDasharray="4 4" strokeWidth="1" />
        <polygon fill="var(--chart-color)" fillOpacity="0.14" points={`0,${height} ${points} ${width},${height}`} />
        <polyline fill="none" stroke="var(--chart-color)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" points={points} />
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
    return () => { cancelled = true; clearTimeout(timer); };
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

  const sortedHistory = [...history].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const filteredHistory = sortedHistory.filter(item => !gameFilter || item.game_id === gameFilter);
  const fpsSamples = useMemo(() => (stats?.recent_frametimes_ms ?? [])
    .filter(ms => Number.isFinite(ms) && ms > 0).map(ms => 1000 / ms), [stats]);
  const fpsCeiling = Math.max(60, ...fpsSamples);

  return (
    <BlurFade delayMs={80} className="min-w-0">
      <section className="gcc-card gcc-frame-panel space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-white">
            <Gauge size={18} className="text-emerald-400" /> FPS &amp; frametime
          </h3>
          <p className="mt-0.5 text-xs text-neutral-400">
            Self-contained Windows ETW capture via built-in PresentMon. No separate install or path setup required.
          </p>
        </div>
        <span className={`gcc-pill ${engineReady ? 'gcc-pill-emerald' : engine?.etw_permission_state === 'denied' ? 'gcc-pill-amber' : 'gcc-pill-slate'}`}>
          {engineLabel}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className={`gcc-pill ${stats?.pid ? 'gcc-pill-emerald' : 'gcc-pill-slate'}`}>
          {stats?.pid ? `Capturing PID ${stats.pid}` : pid ? `Detected PID ${pid}` : 'Idle'}
        </span>
        <span className="text-neutral-500">Automatic game detection enabled on Windows</span>
      </div>

      {engine?.etw_permission_state === 'denied' && engine.setup_guidance && (
        <div role="status" className="gcc-alert gcc-alert-warn">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">Administrator-authorized ETW setup (one-time)</p>
            <p className="mt-0.5">{engine.setup_guidance}</p>
          </div>
        </div>
      )}
      {error && <p role="alert" className="gcc-alert gcc-alert-err">{error}</p>}

      {isTauri() && !stats?.pid && (
        <div className="gcc-card-subtle space-y-2.5">
          <p className="text-xs font-medium text-neutral-300">ONYX automatically starts FPS capture when an installed game comes to the foreground.</p>
          <details className="gcc-performance-details">
          <summary>Advanced · Select a process manually</summary>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => void refreshTargets()} className="gcc-btn py-1.5 text-xs">
              <RefreshCw size={13} /> Refresh processes
            </button>
            <select aria-label="Game process" value={target} onChange={e => setTarget(e.target.value)} className="gcc-control w-auto min-w-[200px] flex-1">
              <option value="">Select process</option>
              {targets.map(([id, name]) => <option key={id} value={id}>{name} (PID {id})</option>)}
            </select>
            <ShimmerButton disabled={!target} onClick={() => void attach()} className="gcc-btn gcc-btn-primary py-1.5 text-xs">
              Start capture
            </ShimmerButton>
          </div>
          <p className="text-[11px] text-neutral-500">Manual captures show live metrics without saving a game benchmark.</p>
          </details>
        </div>
      )}

      {stats?.manual && stats.pid && (
        <button onClick={() => void stopManual()} className="gcc-btn gcc-btn-danger py-1.5 text-xs">
          {stats.automatic ? 'Stop automatic capture' : 'Stop manual capture'}
        </button>
      )}
      {actionError && <p role="alert" className="gcc-alert gcc-alert-err">{actionError}</p>}

      {(!stats || stats.samples === 0) && (
        <p role="status" className="gcc-alert text-neutral-300">
          {stats?.pid
            ? stats.target_rows > 0
              ? `Received ${stats.target_rows} game rows, but no valid frame intervals yet.`
              : stats.stream_rows > 0
                ? `PresentMon received ${stats.stream_rows} rows from other processes and none from the selected game.`
                : 'Waiting for PresentMon frame events…'
            : 'Waiting for an installed game. Open or focus your game to start capture automatically.'}
        </p>
      )}

      <BorderBeam duration={10} colorFrom="#ff4d6d" colorTo="#e9bb91" opacity={stats?.pid ? 0.85 : 0.42} className="rounded-[20px]">
        <SpotlightCard className="gcc-fps-hero" spotColor="rgba(255, 196, 186, 0.14)" spotSize={360}>
          <div className="gcc-fps-live">
            <div className="gcc-fps-readout">
              <span className="gcc-fps-eyebrow">
                <i className={`gcc-fps-dot ${stats?.pid ? 'is-live' : ''}`} />
                Presented FPS
              </span>
              <strong className="gcc-fps-value">
                <span>{stats?.fps == null ? '—' : <AnimatedNumber value={stats.fps} />}</span>
                <small>FPS</small>
              </strong>
              <span className="gcc-fps-sub">
                {stats?.pid ? `Live swap chain · PID ${stats.pid}` : 'Awaiting game capture'}
              </span>
            </div>
            <div className="gcc-fps-chart-wrap">
              <TelemetryChart values={fpsSamples} ceiling={fpsCeiling} label="Recent presented FPS from frame intervals" />
              <div className="gcc-fps-chart-meta">
                <span>{fpsSamples.length > 0 ? `${fpsSamples.length} frame intervals` : 'No interval samples yet'}</span>
                <span>Ceiling {fpsCeiling.toFixed(0)} FPS</span>
              </div>
            </div>
          </div>
        </SpotlightCard>
      </BorderBeam>

      <div className="gcc-frame-metrics">
        {[
          { label: 'Displayed FPS', value: format(stats?.displayed_fps), unit: '', accent: '#4ade80' },
          { label: 'Frame time', value: format(stats?.frametime_ms), unit: 'ms', accent: '#f3bf7a' },
          { label: 'Average FPS', value: format(stats?.average_fps), unit: '', accent: '#ff6b7a' },
          { label: '1% low', value: format(stats?.low_1_percent), unit: '', accent: '#b79eff' },
          { label: '0.1% low', value: format(stats?.low_0_1_percent), unit: '', accent: '#f472b6' },
          { label: 'Stutters', value: stats?.samples ? String(stats.stutter_count) : '—', unit: '', accent: '#fb923c' },
          { label: 'Frames', value: String(stats?.samples ?? 0), unit: '', accent: '#e9bb91' },
        ].map(({ label, value, unit, accent }) => (
          <SpotlightCard
            key={label}
            className="gcc-frame-tile"
            spotColor="rgba(255, 224, 218, 0.12)"
            spotSize={200}
            style={{ '--tile-accent': accent } as React.CSSProperties}
          >
            <div className="gcc-frame-tile-head">
              <span className="gcc-frame-tile-label">{label}</span>
              <span className="gcc-frame-tile-dot" aria-hidden="true" />
            </div>
            <strong className="gcc-frame-tile-value">
              <span>{value}</span>
              {unit && <small>{unit}</small>}
            </strong>
          </SpotlightCard>
        ))}
      </div>

      {stats && stats.recent_frametimes_ms.length > 1 && <details className="gcc-performance-details">
        <summary>Frametime graph</summary>
        <FrametimeGraph values={stats.recent_frametimes_ms} />
      </details>}

      <p className="text-[11px] text-neutral-500">
        Presented FPS reflects application Present calls on one swap chain; Displayed FPS excludes dropped frames when display timing is reported. Stutters count frames slower than max(33.3 ms, 2× median).
      </p>

      <div className="space-y-3 border-t border-neutral-800/80 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="flex items-center gap-2 text-sm font-bold text-white">
              <BarChart3 size={15} className="text-emerald-400" /> Benchmark history
            </h4>
            <p className="text-xs text-neutral-500">Saved statistics cover up to the last 6,000 frames of each capture.</p>
          </div>
          {history.length > 0 && (
            <select aria-label="Filter benchmarks by game" value={gameFilter} onChange={e => setGameFilter(e.target.value)} className="gcc-control w-auto min-w-[180px]">
              <option value="">All games</option>
              {[...new Map(history.map(item => [item.game_id, item.title])).entries()].map(([id, title]) => (
                <option key={id} value={id}>{title}</option>
              ))}
            </select>
          )}
        </div>

        {history.length === 0 ? (
          <PanelState icon={BarChart3} title="No saved benchmarks yet" description="Completed game captures will appear here for comparison." />
        ) : (
          <>
            {gameFilter && (() => {
              const latest = filteredHistory[0];
              if (!latest) return null;
              const best = Math.max(...filteredHistory.map(item => item.metrics.average_fps ?? 0));
              return (
                <div className="gcc-card-subtle grid grid-cols-2 gap-3 border-emerald-800/50 sm:grid-cols-4">
                  <div><p className="gcc-metric-label">Captures</p><strong className="text-base text-white">{filteredHistory.length}</strong></div>
                  <div><p className="gcc-metric-label">Latest avg</p><strong className="text-base text-emerald-300">{format(latest.metrics.average_fps)} FPS</strong></div>
                  <div><p className="gcc-metric-label">Best avg</p><strong className="text-base text-white">{best > 0 ? `${format(best)} FPS` : '—'}</strong></div>
                  <div><p className="gcc-metric-label">Latest 1% low</p><strong className="text-base text-white">{format(latest.metrics.low_1_percent)} FPS</strong></div>
                </div>
              );
            })()}
            <div className="space-y-2">
              {filteredHistory.map(item => {
                const baseline = previousGameBenchmark(history, item)?.metrics.average_fps;
                const average = item.metrics.average_fps;
                const delta = baseline != null && average != null ? average - baseline : null;
                return (
                  <div key={item.session_id} className="gcc-card-subtle flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-white">{item.title}</p>
                      <p className="text-xs text-neutral-500">{item.created_at}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="gcc-pill gcc-pill-emerald">{format(item.metrics.average_fps)} avg FPS</span>
                      <span className="gcc-pill">1% {format(item.metrics.low_1_percent)}</span>
                      <span className="gcc-pill">0.1% {format(item.metrics.low_0_1_percent)}</span>
                      <span className="gcc-pill">{item.metrics.stutter_count} stutters</span>
                      {delta != null && (
                        <span className={`gcc-pill ${delta >= 0 ? 'gcc-pill-emerald' : 'gcc-pill-crimson'}`}>
                          {delta >= 0 ? '+' : ''}{delta.toFixed(1)} FPS vs prev
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </section>
    </BlurFade>
  );
}
