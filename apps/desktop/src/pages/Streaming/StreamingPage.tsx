import React, { useEffect, useState } from 'react';
import { Circle, KeyRound, MonitorUp, Radio, RefreshCw, Square, Trash2, Video } from 'lucide-react';
import { useRecordingStore } from '../../stores/useRecordingStore';
import { useRoomStore } from '../../stores/useRoomStore';
import { mediaService, ObsOverview } from '../../services/mediaService';

function SharedVideo({ stream, name }: { stream: MediaStream; name: string }) {
  return (
    <div className="space-y-2">
      <video
        autoPlay
        playsInline
        muted
        controls
        ref={element => { if (element) element.srcObject = stream; }}
        className="aspect-video w-full rounded-xl bg-black"
      />
      <p className="text-xs text-neutral-400">{name} · Screen share</p>
    </div>
  );
}

export const StreamingPage: React.FC = () => {
  const recording = useRecordingStore();
  const room = useRoomStore();
  const [quality, setQuality] = useState<'balanced' | 'high' | 'ultra'>('high');
  const [microphone, setMicrophone] = useState(true);
  const [obsPort, setObsPort] = useState('4455');
  const [obsHost, setObsHost] = useState('127.0.0.1');
  const [obsPassword, setObsPassword] = useState('');
  const [obsHasSavedPassword, setObsHasSavedPassword] = useState(false);
  const [obsOverview, setObsOverview] = useState<ObsOverview | null>(null);
  const [selectedScene, setSelectedScene] = useState('');
  const [obsMessage, setObsMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [obsBusy, setObsBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void mediaService.obsConnection().then(async ({ host, port }) => {
      if (!active) return;
      setObsHost(host); setObsPort(String(port));
      const saved = await mediaService.obsHasPassword(host, port);
      if (!active) return;
      setObsHasSavedPassword(saved);
      if (saved) {
        const overview = await mediaService.obsOverview(port, '', host);
        if (active) { setObsOverview(overview); setSelectedScene(overview.current_scene ?? overview.scenes[0] ?? ''); }
      }
    }).catch(error => {
      if (active) setObsMessage({ text: String(error), error: true });
    });
    return () => { active = false; };
  }, []);

  function parsedObsPort(): number | null {
    const port = Number(obsPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setObsMessage({ text: 'Enter a valid port (1–65535).', error: true });
      return null;
    }
    return port;
  }

  async function refreshObs() {
    const port = parsedObsPort();
    if (port == null) return;
    setObsBusy(true);
    try {
      const overview = await mediaService.obsOverview(port, obsPassword, obsHost.trim());
      await mediaService.obsSaveConnection(obsHost.trim(), port);
      setObsHasSavedPassword(await mediaService.obsHasPassword(obsHost.trim(), port));
      setObsOverview(overview);
      setSelectedScene(overview.current_scene ?? overview.scenes[0] ?? '');
      setObsMessage({
        text: `Connected · Recording ${overview.recording_active ? 'active' : 'inactive'} · Streaming ${overview.streaming_active ? 'active' : 'inactive'}`,
      });
    } catch (error) {
      setObsOverview(null);
      setObsMessage({ text: String(error), error: true });
    } finally {
      setObsBusy(false);
    }
  }

  async function controlObs(action: Parameters<typeof mediaService.obsControl>[0], sceneName?: string) {
    const port = parsedObsPort();
    if (port == null) return;
    setObsBusy(true);
    try {
      const result = await mediaService.obsControl(action, port, obsPassword, sceneName, obsHost.trim());
      if (action === 'status' || action === 'stream_status') {
        setObsMessage({ text: `OBS ${action === 'status' ? 'recording' : 'streaming'} ${result.outputActive ? 'active' : 'inactive'}` });
      } else if (action === 'set_scene' && sceneName) {
        setObsMessage({ text: `Switched OBS scene to "${sceneName}".` });
        setObsOverview(prev => prev ? { ...prev, current_scene: sceneName } : prev);
      } else {
        setObsMessage({ text: 'OBS accepted the command.' });
        void refreshObs();
      }
    } catch (error) {
      setObsMessage({ text: String(error), error: true });
    } finally {
      setObsBusy(false);
    }
  }

  async function saveObsPassword() {
    if (!obsPassword) { setObsMessage({ text: 'Enter a password before saving.', error: true }); return; }
    setObsBusy(true);
    try {
      const port = parsedObsPort();
      if (port === null) return;
      await mediaService.obsSavePassword(obsPassword, obsHost.trim(), port);
      setObsPassword('');
      setObsHasSavedPassword(true);
      setObsMessage({ text: 'OBS password saved in OS credential storage.' });
    } catch (error) {
      setObsMessage({ text: String(error), error: true });
    } finally {
      setObsBusy(false);
    }
  }

  async function clearObsPassword() {
    setObsBusy(true);
    try {
      const port = parsedObsPort();
      if (port === null) return;
      await mediaService.obsClearPassword(obsHost.trim(), port);
      setObsHasSavedPassword(false);
      setObsMessage({ text: 'Saved OBS password removed from OS credential storage.' });
    } catch (error) {
      setObsMessage({ text: String(error), error: true });
    } finally {
      setObsBusy(false);
    }
  }

  return (
    <div className="gcc-content-page gcc-streaming-page">
      <header className="gcc-page-header">
        <h2>Streaming &amp; recording</h2>
        <p>Record your screen locally, share it with your voice room, or control OBS Studio via obs-websocket v5.</p>
      </header>

      <div className="gcc-stream-grid grid flex-1 grid-cols-1 items-start gap-4 lg:grid-cols-[1.15fr_1fr]">
        <section className="gcc-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-bold text-white">
              <Video className="h-5 w-5 text-emerald-400" /> Built-in recorder
            </h3>
            <span className={`gcc-pill ${recording.recording ? 'gcc-pill-crimson' : 'gcc-pill-slate'}`}>
              {recording.recording ? 'Recording live' : 'Ready'}
            </span>
          </div>
          <label className="block space-y-1 text-xs font-medium text-neutral-300">
            Compression quality
            <select
              value={quality}
              disabled={recording.recording || recording.busy}
              onChange={e => setQuality(e.target.value as typeof quality)}
              className="gcc-control max-w-sm"
            >
              <option value="balanced">Balanced · 8 Mbps</option>
              <option value="high">High · 20 Mbps</option>
              <option value="ultra">Ultra · 35 Mbps</option>
            </select>
          </label>
          <label className="flex items-center gap-2.5 text-sm text-neutral-300">
            <input
              type="checkbox"
              checked={microphone}
              disabled={recording.recording || recording.busy}
              onChange={e => setMicrophone(e.target.checked)}
            />
            Include microphone
          </label>
          <p className="text-xs leading-relaxed text-neutral-400">
            Keeps the captured resolution and requests system audio when available. Higher quality uses more disk space.
          </p>
          <button
            disabled={recording.busy}
            onClick={() => recording.recording ? recording.stop() : void recording.start(quality, microphone)}
            className={`gcc-btn ${recording.recording ? 'gcc-btn-danger' : 'gcc-btn-primary'}`}
          >
            {recording.recording ? <Square className="h-4 w-4 fill-current" /> : <Circle className="h-4 w-4 fill-current" />}
            {recording.recording ? 'Stop and save' : recording.busy ? 'Preparing / saving…' : 'Start recording'}
          </button>
          {recording.message && <p role="status" className="gcc-alert">{recording.message}</p>}
          {recording.path && <p className="break-all font-mono text-[11px] text-neutral-500">File · {recording.path}</p>}
        </section>

        <section className="gcc-card space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-base font-bold text-white">
              <MonitorUp className="h-5 w-5 text-emerald-400" /> Room screen sharing
            </h3>
            <span className={`gcc-pill ${room.connected ? 'gcc-pill-emerald' : 'gcc-pill-slate'}`}>
              {room.connected ? 'Room connected' : 'Offline'}
            </span>
          </div>
          <p className="text-sm text-neutral-400">
            {room.connected ? 'Share your screen with peers in your active voice room.' : 'Host or join a voice room from Audio Studio to share your screen.'}
          </p>
          <button
            disabled={!room.connected}
            onClick={() => void room.toggleShare()}
            className={`gcc-btn ${room.sharing ? 'gcc-btn-danger' : ''}`}
          >
            <MonitorUp className="h-4 w-4" />
            {room.sharing ? 'Stop sharing' : 'Share screen'}
          </button>
          {room.error && <p role="status" className="gcc-alert gcc-alert-err">{room.error}</p>}
          {room.people.filter(person => person.stream).map(person => (
            <SharedVideo key={person.id} stream={person.stream!} name={person.name} />
          ))}
        </section>
      </div>

      <section className="gcc-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-white">
              <Radio className="h-5 w-5 text-emerald-400" /> OBS Studio control
            </h3>
            <p className="mt-0.5 text-xs text-neutral-400">
              Connect to OBS on this PC or a trusted private LAN. WebSocket traffic is unencrypted, so use a trusted network.
            </p>
          </div>
          <span className={`gcc-pill ${obsOverview?.connected ? 'gcc-pill-emerald' : 'gcc-pill-slate'}`}>
            {obsOverview?.connected ? `Connected (${obsHost})` : 'Disconnected'}
          </span>
        </div>

        <div className="grid gap-3 md:grid-cols-[1fr_100px_1fr_auto] md:items-end">
          <label className="space-y-1 text-xs font-medium text-neutral-300">
            OBS address
            <input value={obsHost} onChange={e => { setObsHost(e.target.value); setObsOverview(null); setObsHasSavedPassword(false); setObsPassword(''); }}
              className="gcc-control font-mono" />
          </label>
          <label className="space-y-1 text-xs font-medium text-neutral-300">
            Port
            <input value={obsPort} onChange={e => { setObsPort(e.target.value); setObsOverview(null); setObsHasSavedPassword(false); }} className="gcc-control font-mono" />
          </label>
          <label className="space-y-1 text-xs font-medium text-neutral-300">
            WebSocket password {obsHasSavedPassword && <span className="text-emerald-400">(saved in keychain)</span>}
            <input
              type="password"
              autoComplete="off"
              placeholder={obsHasSavedPassword ? 'Using saved password' : 'Enter OBS WebSocket password'}
              value={obsPassword}
              onChange={e => setObsPassword(e.target.value)}
              className="gcc-control"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button disabled={obsBusy} onClick={() => void refreshObs()} className="gcc-btn gcc-btn-primary">
              <RefreshCw size={14} className={obsBusy ? 'animate-spin' : ''} /> Connect / refresh
            </button>
            <button disabled={obsBusy || !obsPassword} onClick={() => void saveObsPassword()} className="gcc-btn">
              <KeyRound size={14} /> Save
            </button>
            {obsHasSavedPassword && (
              <button disabled={obsBusy} onClick={() => void clearObsPassword()} className="gcc-btn gcc-btn-danger" aria-label="Clear saved OBS password">
                <Trash2 size={14} /> Clear
              </button>
            )}
          </div>
        </div>

        {obsOverview && obsOverview.scenes.length > 0 && (
          <div className="gcc-card-subtle flex flex-wrap items-end gap-3">
            <label className="min-w-[200px] flex-1 space-y-1 text-xs font-medium text-neutral-300">
              Active scene ({obsOverview.current_scene ?? '—'})
              <select value={selectedScene} onChange={e => setSelectedScene(e.target.value)} className="gcc-control">
                {obsOverview.scenes.map(scene => <option key={scene} value={scene}>{scene}</option>)}
              </select>
            </label>
            <button disabled={obsBusy || !selectedScene} onClick={() => void controlObs('set_scene', selectedScene)} className="gcc-btn">
              Switch scene
            </button>
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          <div className="gcc-card-subtle space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Recording</p>
              <span className={`gcc-pill ${obsOverview?.recording_active ? 'gcc-pill-crimson' : 'gcc-pill-slate'}`}>
                {obsOverview?.recording_active ? 'Active' : 'Idle'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button disabled={obsBusy} onClick={() => void controlObs('status')} className="gcc-btn">Check status</button>
              <button disabled={obsBusy} onClick={() => void controlObs('start_record')} className="gcc-btn gcc-btn-primary">Start recording</button>
              <button disabled={obsBusy} onClick={() => void controlObs('stop_record')} className="gcc-btn gcc-btn-danger">Stop recording</button>
            </div>
          </div>

          <div className="gcc-card-subtle space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Streaming</p>
              <span className={`gcc-pill ${obsOverview?.streaming_active ? 'gcc-pill-crimson' : 'gcc-pill-slate'}`}>
                {obsOverview?.streaming_active ? 'Live' : 'Idle'}
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              <button disabled={obsBusy} onClick={() => void controlObs('stream_status')} className="gcc-btn">Check status</button>
              <button disabled={obsBusy} onClick={() => void controlObs('start_stream')} className="gcc-btn gcc-btn-primary">Start stream</button>
              <button disabled={obsBusy} onClick={() => void controlObs('stop_stream')} className="gcc-btn gcc-btn-danger">Stop stream</button>
            </div>
          </div>
        </div>

        {obsMessage && <p role="status" className={`gcc-alert ${obsMessage.error ? 'gcc-alert-err' : 'gcc-alert-ok'}`}>{obsMessage.text}</p>}
      </section>
    </div>
  );
};
