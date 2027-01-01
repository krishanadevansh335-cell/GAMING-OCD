import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Clapperboard, Film, Play, Radio, Save, Scissors, Square, Trash2 } from 'lucide-react';
import { useReplayStore } from '../../stores/useReplayStore';

export function ReplayPage() {
  const replay = useReplayStore();
  const [seconds, setSeconds] = useState(30);
  const [editing, setEditing] = useState<string | null>(null);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(15);
  const [preview, setPreview] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState('');
  async function remove(id: string) {
    try {
      await invoke('replay_delete', { id });
      if (preview === id) setPreview(null);
      setDeleting(null); await replay.refresh(); setError('');
    } catch (e) { setError(String(e)); }
  }
  useEffect(() => { void replay.refresh(); }, [replay.refresh]);
  return <div className="space-y-5 p-4 md:p-6">
    <header><p className="text-xs uppercase tracking-widest text-[var(--gcc-muted,#bfa1aa)]">Capture studio</p>
      <h1 className="mt-1 text-3xl font-bold">ONYX Replay</h1>
      <p className="mt-2 text-sm opacity-75">Keep a rolling capture and save the moments worth keeping.</p></header>
    <section className="gcc-card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Radio size={19} /> Replay buffer</h2>
        <span className="rounded-full border border-current/20 px-3 py-1 text-xs">{replay.active ? 'Live capture' : 'Stopped'}</span>
      </div>
      <p className="text-sm opacity-75">Choose a screen or window when starting. Capture stays active while you use ONYX. On Windows, Ctrl+Shift+F9 saves the last 30 seconds when the shortcut is available. System audio depends on the capture source.</p>
      {replay.available === false && <p className="text-sm text-amber-400">FFmpeg is required on PATH to save and trim clips.</p>}
      <div className="flex flex-wrap items-center gap-3">
        <button className="gcc-btn" disabled={replay.busy || replay.available !== true} onClick={() => replay.active ? replay.stop() : void replay.start()}>
          {replay.active ? <Square size={16} /> : <Radio size={16} />} {replay.active ? 'Stop capture' : 'Start capture'}
        </button>
        <label className="flex items-center gap-2 text-sm">Save last
          <select className="gcc-control" value={seconds} onChange={e => setSeconds(Number(e.target.value))}>
            {[30, 60, 120, 300].map(s => <option key={s} value={s}>{s} seconds</option>)}
          </select>
        </label>
        <button className="gcc-btn" disabled={!replay.active || replay.busy} onClick={() => void replay.save(seconds)}><Save size={16} /> Save replay</button>
      </div>
      {replay.active && <p className="text-sm">Buffered {Math.floor(replay.buffered)} seconds</p>}
      <p role="status" className="text-sm opacity-80">{replay.message}</p>
    </section>
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-xl font-semibold"><Clapperboard size={20} /> Clip gallery</h2>
      {!replay.clips.length && <div className="gcc-card flex items-center gap-3 p-5 text-sm opacity-75"><Film size={22} /> Saved replays will appear here.</div>}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {replay.clips.map(clip => <article key={clip.id} className="gcc-card space-y-3 p-4">
          <div className="flex items-center gap-3"><span className="rounded-xl bg-white/10 p-3"><Film size={20} /></span>
            <div><h3 className="font-semibold">{new Date(clip.created_ms).toLocaleString()}</h3><p className="text-xs opacity-70">{(clip.bytes / 1048576).toFixed(1)} MiB · WebM</p></div></div>
          <div className="flex flex-wrap gap-2"><button className="gcc-btn" onClick={() => setPreview(preview === clip.id ? null : clip.id)}><Play size={15} /> Preview</button>
            <button className="gcc-btn" onClick={() => setEditing(editing === clip.id ? null : clip.id)}><Scissors size={15} /> Trim</button>
            <button className="gcc-btn" aria-label="Delete clip" onClick={() => setDeleting(deleting === clip.id ? null : clip.id)}><Trash2 size={15} /></button></div>
          {preview === clip.id && <video className="w-full rounded-xl" controls preload="metadata"
            src={(/Windows/i.test(navigator.userAgent) ? 'http://onyx-replay.localhost/' : 'onyx-replay://localhost/') + clip.id} />}
          {deleting === clip.id && <div className="flex flex-wrap items-center gap-2 text-sm">Delete this clip?
            <button className="gcc-btn" onClick={() => void remove(clip.id)}>Delete</button>
            <button className="gcc-btn" onClick={() => setDeleting(null)}>Cancel</button></div>}
          {editing === clip.id && <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs">Start (s)<input className="gcc-control block w-20" type="number" min="0" value={start} onChange={e => setStart(Number(e.target.value))} /></label>
            <label className="text-xs">End (s)<input className="gcc-control block w-20" type="number" min="1" value={end} onChange={e => setEnd(Number(e.target.value))} /></label>
            <button className="gcc-btn" disabled={replay.busy || start < 0 || end <= start} onClick={() => void replay.trim(clip.id, start, end)}>Save copy</button>
          </div>}
        </article>)}
      </div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
    </section>
  </div>;
}
