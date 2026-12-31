import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { Mic, MicOff, Monitor, Save, Volume2, VolumeX } from 'lucide-react';
import { useRoomStore } from '../../stores/useRoomStore';

interface Frames {
  pid: number | null;
  fps: number | null;
  frametime_ms: number | null;
  low_1_percent: number | null;
  samples: number;
  error: string | null;
}
interface System { cpu_percent: number | null; ram_used_mb: number; ram_total_mb: number }
interface Gpu { utilization_percent: number | null }

interface HudConfig {
  corner: string;
  scale: number;
  opacity: number;
  click_through: boolean;
  shortcut: string;
}

interface HudStatus {
  open: boolean;
  config: HudConfig;
  shortcut_supported: boolean;
  shortcut_registered: boolean;
  shortcut_note: string;
  platform_note: string;
}

interface HudVoiceParticipant { id: string; name: string; speaking: boolean | null }
interface HudVoiceState {
  connected: boolean;
  muted: boolean;
  deafened: boolean;
  participants: HudVoiceParticipant[];
  speaking_supported: boolean;
}

const number = (value: number | null | undefined, unit: string) =>
  value == null ? '—' : `${value.toFixed(1)}${unit}`;

export function PerformanceHud() {
  const [frames, setFrames] = useState<Frames | null>(null);
  const [system, setSystem] = useState<System | null>(null);
  const [gpu, setGpu] = useState<Gpu | null>(null);
  const [voice, setVoice] = useState<HudVoiceState>({
    connected: false,
    muted: false,
    deafened: false,
    participants: [],
    speaking_supported: false,
  });

  const params = new URLSearchParams(window.location.search);
  const requestedScale = Number(params.get('scale') || 100);
  const requestedOpacity = Number(params.get('opacity') || 90);
  const requestedInteractive = params.get('interactive') === '1';

  const [scale, setScale] = useState(
    Math.max(75, Math.min(150, Number.isFinite(requestedScale) ? requestedScale : 100)) / 100,
  );
  const [opacity, setOpacity] = useState(
    Math.max(30, Math.min(100, Number.isFinite(requestedOpacity) ? requestedOpacity : 90)) / 100,
  );
  const [interactive, setInteractive] = useState(requestedInteractive);

  useEffect(() => {
    document.documentElement.classList.add('hud-transparent');
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (isTauri()) {
        const [f, s, g] = await Promise.allSettled([
          invoke<Frames>('get_frame_stats'),
          invoke<System>('get_performance_metrics'),
          invoke<Gpu[]>('get_gpu_metrics'),
        ]);
        if (!stopped) {
          setFrames(f.status === 'fulfilled' ? f.value : null);
          setSystem(s.status === 'fulfilled' ? s.value : null);
          setGpu(g.status === 'fulfilled' ? g.value[0] ?? null : null);
        }
      }
      if (!stopped) timer = setTimeout(poll, 2000);
    }
    void poll();

    let unlistenVoice: (() => void) | undefined;
    let unlistenCfg: (() => void) | undefined;
    if (isTauri()) {
      void invoke<HudVoiceState>('get_hud_voice_state')
        .then(v => { if (!stopped) setVoice(v); })
        .catch(() => {});
      void listen<HudVoiceState>('hud-voice-state', e => {
        if (!stopped) setVoice(e.payload);
      }).then(fn => { unlistenVoice = fn; });
      void listen<HudConfig>('hud-config-updated', e => {
        if (stopped) return;
        setScale(Math.max(75, Math.min(150, e.payload.scale)) / 100);
        setOpacity(Math.max(30, Math.min(100, e.payload.opacity)) / 100);
        setInteractive(!e.payload.click_through);
      }).then(fn => { unlistenCfg = fn; });
    }

    return () => {
      stopped = true;
      clearTimeout(timer);
      unlistenVoice?.();
      unlistenCfg?.();
      document.documentElement.classList.remove('hud-transparent');
    };
  }, []);

  const triggerVoiceAction = (action: 'toggle_mute' | 'toggle_deafen') => {
    if (!isTauri() || !interactive) return;
    void invoke('send_hud_voice_action', { action }).catch(() => {});
  };

  return (
    <div
      className="hud-panel"
      style={{
        fontSize: 13 * scale,
        padding: 10 * scale,
        opacity,
        pointerEvents: interactive ? 'auto' : 'none',
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <strong>Onyx · Overlay</strong>
        <span className="text-[0.75em] opacity-70">{interactive ? 'Interactive' : 'Click-through'}</span>
      </div>
      <div className="hud-grid">
        <span>FPS <b>{number(frames?.fps, '')}</b></span>
        <span>Frame <b>{number(frames?.frametime_ms, ' ms')}</b></span>
        <span>1% low <b>{number(frames?.low_1_percent, '')}</b></span>
        <span>CPU <b>{number(system?.cpu_percent, '%')}</b></span>
        <span>GPU <b>{number(gpu?.utilization_percent, '%')}</b></span>
        <span>RAM <b>{system ? `${(system.ram_used_mb / 1024).toFixed(1)} GB` : '—'}</b></span>
      </div>
      {voice.connected && (
        <div className="mt-1.5 border-t border-white/15 pt-1 text-[0.8em]">
          <div className="flex items-center justify-between gap-2">
            <span>Voice · {voice.participants.length} peer{voice.participants.length === 1 ? '' : 's'}</span>
            {interactive && (
              <div className="flex gap-1">
                <button
                  type="button"
                  aria-label={voice.muted ? 'Unmute microphone' : 'Mute microphone'}
                  onClick={() => triggerVoiceAction('toggle_mute')}
                  className="rounded border border-white/20 px-1 py-0.5"
                >
                  {voice.muted ? <MicOff className="h-3 w-3 text-rose-300" /> : <Mic className="h-3 w-3 text-emerald-300" />}
                </button>
                <button
                  type="button"
                  aria-label={voice.deafened ? 'Undeafen audio' : 'Deafen audio'}
                  onClick={() => triggerVoiceAction('toggle_deafen')}
                  className="rounded border border-white/20 px-1 py-0.5"
                >
                  {voice.deafened ? <VolumeX className="h-3 w-3 text-rose-300" /> : <Volume2 className="h-3 w-3 text-emerald-300" />}
                </button>
              </div>
            )}
          </div>
          {!voice.speaking_supported && (
            <small className="block opacity-65">Speaking indicator unavailable in current voice engine</small>
          )}
        </div>
      )}
      {!frames?.samples && <small>{frames?.error || 'Waiting for frame capture'}</small>}
    </div>
  );
}

export function HudControls() {
  const [status, setStatus] = useState<HudStatus | null>(null);
  const [corner, setCorner] = useState('top-right');
  const [scale, setScale] = useState(100);
  const [opacity, setOpacity] = useState(90);
  const [clickThrough, setClickThrough] = useState(true);
  const [shortcut, setShortcut] = useState('Ctrl+Shift+F10');
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const room = useRoomStore();

  useEffect(() => {
    if (!isTauri()) return;
    void invoke<HudStatus>('get_hud_status')
      .then(s => {
        setStatus(s);
        setOpen(s.open);
        setCorner(s.config.corner);
        setScale(s.config.scale);
        setOpacity(s.config.opacity);
        setClickThrough(s.config.click_through);
        setShortcut(s.config.shortcut);
      })
      .catch(e => setError(String(e)));
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    const payload: HudVoiceState = {
      connected: room.connected,
      muted: room.muted,
      deafened: room.deafened,
      participants: room.people.map(p => ({ id: p.id, name: p.name, speaking: null })),
      speaking_supported: false,
    };
    void invoke('sync_hud_voice_state', { state: payload }).catch(() => {});
  }, [room.connected, room.muted, room.deafened, room.people]);

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    void listen<string>('hud-voice-action', e => {
      const store = useRoomStore.getState();
      if (e.payload === 'toggle_mute') store.setMuted(!store.muted);
      if (e.payload === 'toggle_deafen') store.setDeafened(!store.deafened);
    }).then(fn => { unlisten = fn; });
    return () => { unlisten?.(); };
  }, []);

  async function saveConfig() {
    setError(''); setMessage('');
    try {
      const next = await invoke<HudStatus>('update_hud_config', {
        config: { corner, scale, opacity, click_through: clickThrough, shortcut },
      });
      setStatus(next); setOpen(next.open); setMessage(next.shortcut_note);
    } catch (e) { setError(String(e)); }
  }

  async function toggle() {
    try {
      setError(''); setMessage('');
      setOpen(await invoke<boolean>('toggle_performance_hud', { corner, scale, opacity, clickThrough }));
    } catch (e) { setError(String(e)); }
  }

  async function toggleClickThrough() {
    const nextVal = !clickThrough;
    setClickThrough(nextVal);
    if (!isTauri()) return;
    try {
      setError('');
      await invoke<boolean>('set_hud_click_through', { enabled: nextVal });
    } catch (e) { setError(String(e)); }
  }

  return (
    <section className="gcc-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-white">
            <Monitor size={17} className="text-emerald-400" /> In-game overlay (Performance HUD)
          </h3>
          <p className="mt-0.5 text-xs text-neutral-400">
            Separate transparent desktop window — no DLL injection, hooks, or memory writes. Exclusive fullscreen may hide desktop overlays.
          </p>
        </div>
        <span className={`gcc-pill ${open ? 'gcc-pill-emerald' : 'gcc-pill-slate'}`}>
          {open ? 'Overlay open' : 'Overlay closed'}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="space-y-1 text-xs text-neutral-400">
          Position
          <select aria-label="HUD position" value={corner} onChange={e => setCorner(e.target.value)} className="gcc-control">
            {['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs text-neutral-400">
          Size ({scale}%)
          <select aria-label="HUD size" value={scale} onChange={e => setScale(Number(e.target.value))} className="gcc-control">
            {[75, 100, 125, 150].map(s => <option key={s} value={s}>{s}%</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs text-neutral-400">
          Opacity ({opacity}%)
          <input type="range" min={30} max={100} value={opacity} onChange={e => setOpacity(Number(e.target.value))} className="mt-2.5 block w-full accent-emerald-400" />
        </label>
        <label className="space-y-1 text-xs text-neutral-400">
          Global toggle shortcut
          <input value={shortcut} onChange={e => setShortcut(e.target.value)} placeholder="Ctrl+Shift+F10" className="gcc-control font-mono" />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button disabled={!isTauri()} onClick={() => void toggle()} className={`gcc-btn ${open ? 'gcc-btn-danger' : 'gcc-btn-primary'}`}>
          {open ? 'Close overlay' : 'Open overlay'}
        </button>
        <button disabled={!isTauri()} onClick={() => void saveConfig()} className="gcc-btn">
          <Save size={14} /> Save settings &amp; hotkey
        </button>
        <button disabled={!isTauri()} onClick={() => void toggleClickThrough()} className="gcc-btn">
          {clickThrough ? 'Switch to interactive' : 'Switch to click-through'}
        </button>
      </div>

      {status?.shortcut_note && <p className="text-xs text-neutral-500">{status.shortcut_note}</p>}
      {message && <p role="status" className="gcc-alert gcc-alert-ok">{message}</p>}
      {error && <p role="alert" className="gcc-alert gcc-alert-err">{error}</p>}
    </section>
  );
}
