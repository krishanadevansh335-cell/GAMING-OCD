import React, { useState } from 'react';
import { Circle, MonitorUp, Square, Video } from 'lucide-react';
import { useRecordingStore } from '../../stores/useRecordingStore';
import { useRoomStore } from '../../stores/useRoomStore';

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
    </div>
  );
};
