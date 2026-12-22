import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useGameStore } from '../../stores/useGameStore';

interface CaptureEngineStatus {
  available: boolean;
  source: string;
  version: string | null;
  path: string | null;
  etw_note: string;
}

interface FrameStats {
  pid: number | null;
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
  const [enabled, setEnabled] = useState(false);
  const [stats, setStats] = useState<FrameStats | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    invoke<CaptureEngineStatus>('get_frame_capture_status')
      .then(status => { if (!cancelled) setEngine(status); })
      .catch(e => { if (!cancelled) setError(String(e)); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!enabled || !pid || !isTauri()) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function monitor() {
      try {
        await invoke('start_frame_capture', { pid });
        if (cancelled) { await invoke('stop_frame_capture'); return; }
        const poll = async () => {
          try {
            const next = await invoke<FrameStats>('get_frame_stats');
            if (cancelled) return;
            setStats(next);
            setError(next.error ?? '');
          } catch (e) { if (!cancelled) setError(String(e)); }
          if (!cancelled) timer = setTimeout(poll, 1000);
        };
        await poll();
      } catch (e) { if (!cancelled) setError(String(e)); }
    }
    void monitor();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      void invoke('stop_frame_capture').catch(() => {});
      setStats(null);
    };
  }, [enabled, pid]);

  const format = (value: number | null | undefined) => value == null ? '—' : value.toFixed(1);
  const engineReady = engine?.available ?? false;
  const engineLabel = !isTauri()
    ? 'Desktop only'
    : !engine
      ? 'Checking built-in engine…'
      : engine.available
        ? `Built-in PresentMon${engine.version ? ` v${engine.version}` : ''} (${engine.source})`
        : 'Built-in PresentMon unavailable';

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
      <div className="flex flex-wrap items-center gap-3">
        <button
          disabled={!isTauri() || (!enabled && (!pid || !engineReady))}
          onClick={() => { setError(''); setEnabled(!enabled); }}
          className="rounded-lg border border-cyan-700 px-4 py-2 text-sm text-cyan-300 disabled:opacity-40"
        >
          {enabled ? 'Stop capture' : 'Start capture'}
        </button>
        {!pid && <span className="text-xs text-neutral-400">Launch a game through GCC and wait for its process to be verified.</span>}
      </div>
      {engine?.etw_note && <p className="text-xs text-neutral-500">{engine.etw_note}</p>}
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      {stats && (
        <>
          <div className="grid grid-cols-2 gap-3 text-sm text-neutral-300 md:grid-cols-4">
            <p>Presented FPS · {format(stats.fps)}</p>
            <p>Displayed FPS · {format(stats.displayed_fps)}</p>
            <p>Frame time · {format(stats.frametime_ms)} ms</p>
            <p>Average FPS · {format(stats.average_fps)}</p>
            <p>1% low · {format(stats.low_1_percent)}</p>
            <p>0.1% low · {format(stats.low_0_1_percent)}</p>
            <p>Stutters · {stats.stutter_count}</p>
            <p>Frames · {stats.samples}</p>
          </div>
          <FrametimeGraph values={stats.recent_frametimes_ms} />
        </>
      )}
      <p className="text-xs text-neutral-500">
        Presented FPS reflects application Present calls on one swap chain; Displayed FPS excludes dropped frames when PresentMon reports display timing. Stutters count frames slower than max(33.3 ms, 2× median). Capture stops automatically when the game or this page closes.
      </p>
    </section>
  );
}
