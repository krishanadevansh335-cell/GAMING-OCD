import React, { useEffect, useState } from 'react';
import { Circle, MonitorUp, Square, Video } from 'lucide-react';
import { useRecordingStore } from '../../stores/useRecordingStore';
import { useRoomStore } from '../../stores/useRoomStore';
import { mediaService, ObsOverview } from '../../services/mediaService';

function SharedVideo({ stream, name }: { stream: MediaStream; name: string }) {
  return (
    <div className="space-y-2">
      <video autoPlay playsInline muted controls ref={element => { if (element) element.srcObject = stream; }}
        className="aspect-video w-full rounded-xl bg-black" />
      <p className="text-sm text-neutral-400">{name} · Screen share</p>
    </div>
  );
}

export const StreamingPage: React.FC = () => {
  const recording = useRecordingStore();
  const room = useRoomStore();
  const [quality, setQuality] = useState<'balanced' | 'high' | 'ultra'>('high');
  const [microphone, setMicrophone] = useState(true);
  const [obsPort, setObsPort] = useState('4455');
  const [obsPassword, setObsPassword] = useState('');
  const [obsHasSavedPassword, setObsHasSavedPassword] = useState(false);
  const [obsOverview, setObsOverview] = useState<ObsOverview | null>(null);
  const [selectedScene, setSelectedScene] = useState('');
  const [obsMessage, setObsMessage] = useState('');
  const [obsBusy, setObsBusy] = useState(false);

  useEffect(() => {
    mediaService.obsHasPassword().then(setObsHasSavedPassword).catch(() => {});
  }, []);

  function parsedObsPort(): number | null {
    const port = Number(obsPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      setObsMessage('Enter a valid port (1–65535).');
      return null;
    }
    return port;
  }

  async function refreshObs() {
    const port = parsedObsPort();
    if (port == null) return;
    setObsBusy(true);
    try {
      const overview = await mediaService.obsOverview(port, obsPassword);
      setObsOverview(overview);
      setSelectedScene(overview.current_scene ?? overview.scenes[0] ?? '');
      setObsMessage(
        `Connected · Recording ${overview.recording_active ? 'active' : 'inactive'} · Streaming ${overview.streaming_active ? 'active' : 'inactive'}`
      );
    } catch (error) {
      setObsOverview(null);
      setObsMessage(String(error));
    } finally {
      setObsBusy(false);
    }
  }

  async function controlObs(action: Parameters<typeof mediaService.obsControl>[0], sceneName?: string) {
    const port = parsedObsPort();
    if (port == null) return;
    setObsBusy(true);
    try {
      const result = await mediaService.obsControl(action, port, obsPassword, sceneName);
      if (action === 'status' || action === 'stream_status') {
        setObsMessage(`OBS ${action === 'status' ? 'recording' : 'streaming'} ${result.outputActive ? 'active' : 'inactive'}`);
      } else if (action === 'set_scene' && sceneName) {
        setObsMessage(`Switched OBS scene to "${sceneName}".`);
        setObsOverview(prev => prev ? { ...prev, current_scene: sceneName } : prev);
      } else {
        setObsMessage('OBS accepted the command.');
        void refreshObs();
      }
    } catch (error) {
      setObsMessage(String(error));
    } finally {
      setObsBusy(false);
    }
  }

  async function saveObsPassword() {
    if (!obsPassword) { setObsMessage('Enter a password before saving.'); return; }
    setObsBusy(true);
    try {
      await mediaService.obsSavePassword(obsPassword);
      setObsPassword('');
      setObsHasSavedPassword(true);
      setObsMessage('OBS password saved in OS credential storage.');
    } catch (error) {
      setObsMessage(String(error));
    } finally {
      setObsBusy(false);
    }
  }

  async function clearObsPassword() {
    setObsBusy(true);
    try {
      await mediaService.obsClearPassword();
      setObsHasSavedPassword(false);
      setObsMessage('Saved OBS password removed from OS credential storage.');
    } catch (error) {
      setObsMessage(String(error));
    } finally {
      setObsBusy(false);
    }
  }
  return (
    <div className="gcc-content-page gcc-streaming-page">
      <header className="gcc-page-header">
        <h2 className="text-2xl font-bold text-white">Streaming &amp; recording</h2>
        <p className="mt-1 text-sm text-neutral-400">Record your screen locally or share it with your voice room.</p>
      </header>
      <div className="gcc-stream-grid grid flex-1 grid-cols-1 items-start gap-4 lg:grid-cols-[1.2fr_1fr]">
      <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900/50 p-5">
        <h3 className="flex items-center gap-2 font-bold text-white"><Video className="h-5 w-5 text-cyan-400" /> Built-in recorder</h3>
        <label className="block text-sm text-neutral-300">Compression quality
          <select value={quality} disabled={recording.recording || recording.busy} onChange={e => setQuality(e.target.value as typeof quality)}
            className="mt-1 block w-full max-w-sm rounded-lg border border-neutral-700 bg-neutral-950 p-2">
            <option value="balanced">Balanced · 8 Mbps</option>
            <option value="high">High · 20 Mbps</option>
            <option value="ultra">Ultra · 35 Mbps</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-neutral-300">
          <input type="checkbox" checked={microphone} disabled={recording.recording || recording.busy} onChange={e => setMicrophone(e.target.checked)} />
          Include microphone
        </label>
        <p className="text-xs text-neutral-400">Keeps the captured dimensions and requests system audio when available. Video and audio are compressed with lossy codecs. Higher quality uses more storage.</p>
        <button disabled={recording.busy} onClick={() => recording.recording ? recording.stop() : void recording.start(quality, microphone)}
          className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-50 ${recording.recording ? 'bg-rose-600 text-white' : 'bg-cyan-400 text-neutral-950'}`}>
          {recording.recording ? <Square className="h-4 w-4 fill-current" /> : <Circle className="h-4 w-4 fill-current" />}
          {recording.recording ? 'Stop and save' : recording.busy ? 'Preparing / saving…' : 'Start recording'}
        </button>
        {recording.message && <p role="status" className="text-sm text-neutral-300">{recording.message}</p>}
        {recording.path && <p className="break-all text-xs text-neutral-400">File · {recording.path}</p>}
      </section>
      <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900/50 p-5">
        <h3 className="flex items-center gap-2 font-bold text-white"><MonitorUp className="h-5 w-5 text-cyan-400" /> Room screen sharing</h3>
        <p className="text-sm text-neutral-400">{room.connected ? 'Share your screen with people in your voice room.' : 'Host or join a voice room from Audio to share your screen.'}</p>
        <button disabled={!room.connected} onClick={() => void room.toggleShare()}
          className="rounded-lg border border-cyan-700 px-4 py-2 text-sm font-semibold text-cyan-300 disabled:opacity-40">{room.sharing ? 'Stop sharing' : 'Share screen'}</button>
        {room.error && <p role="status" className="text-sm text-rose-300">{room.error}</p>}
        {room.people.filter(person => person.stream).map(person => <SharedVideo key={person.id} stream={person.stream!} name={person.name} />)}
      </section>
      </div>
      <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900/50 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-white">OBS Studio control (obs-websocket v5)</h3>
          <span className={`rounded-full border px-2.5 py-0.5 text-xs ${obsOverview?.connected ? 'border-emerald-800 bg-emerald-950/40 text-emerald-300' : 'border-neutral-700 bg-neutral-900 text-neutral-400'}`}>
            {obsOverview?.connected ? 'Connected (127.0.0.1)' : 'Disconnected'}
          </span>
        </div>
        <p className="text-sm text-neutral-400">
          Connects locally to <code className="text-cyan-400">127.0.0.1</code>. Enable Tools → WebSocket Server Settings in OBS. Passwords are stored only in OS credential storage when saved and are never logged.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm text-neutral-300">Port<input value={obsPort} onChange={e => setObsPort(e.target.value)} className="mt-1 block w-24 rounded bg-neutral-950 p-2" /></label>
          <label className="text-sm text-neutral-300">
            WebSocket password{obsHasSavedPassword ? ' (saved in keychain)' : ''}
            <input type="password" autoComplete="off" placeholder={obsHasSavedPassword ? 'Using saved password' : ''} value={obsPassword} onChange={e => setObsPassword(e.target.value)} className="mt-1 block rounded bg-neutral-950 p-2" />
          </label>
          <button disabled={obsBusy} onClick={() => void refreshObs()} className="rounded-lg bg-cyan-400 px-3 py-2 text-sm font-bold text-neutral-950 disabled:opacity-40">Connect / refresh</button>
          <button disabled={obsBusy || !obsPassword} onClick={() => void saveObsPassword()} className="rounded-lg border border-neutral-700 px-3 py-2 text-sm text-neutral-200 disabled:opacity-40">Save password</button>
          {obsHasSavedPassword && <button disabled={obsBusy} onClick={() => void clearObsPassword()} className="rounded-lg border border-neutral-700 px-3 py-2 text-sm text-neutral-300 disabled:opacity-40">Clear saved</button>}
        </div>
        {obsOverview && obsOverview.scenes.length > 0 && (
          <div className="flex flex-wrap items-end gap-2 border-t border-neutral-800 pt-3">
            <label className="text-sm text-neutral-300">
              Active scene ({obsOverview.current_scene ?? '—'})
              <select value={selectedScene} onChange={e => setSelectedScene(e.target.value)} className="mt-1 block rounded bg-neutral-950 p-2">
                {obsOverview.scenes.map(scene => <option key={scene} value={scene}>{scene}</option>)}
              </select>
            </label>
            <button disabled={obsBusy || !selectedScene} onClick={() => void controlObs('set_scene', selectedScene)} className="rounded-lg border border-cyan-700 px-3 py-2 text-sm text-cyan-300 disabled:opacity-40">Switch scene</button>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {([['status', 'Record status'], ['stream_status', 'Stream status'], ['start_record', 'Start recording'], ['stop_record', 'Stop recording'], ['start_stream', 'Start stream'], ['stop_stream', 'Stop stream']] as const).map(([action, label]) =>
            <button key={action} disabled={obsBusy} onClick={() => void controlObs(action)} className="rounded-lg border border-cyan-700 px-3 py-2 text-sm text-cyan-300 disabled:opacity-40">{label}</button>)}
        </div>
        {obsMessage && <p role="status" className="text-sm text-neutral-300">{obsMessage}</p>}
      </section>
    </div>
  );
};
