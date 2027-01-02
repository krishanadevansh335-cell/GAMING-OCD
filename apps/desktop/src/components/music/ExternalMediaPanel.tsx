import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { Pause, Play, RefreshCw, SkipBack, SkipForward } from 'lucide-react';
import { getSystemMediaStatus } from './SystemMediaControls';

type ExternalSession = { id: string; title: string; artist: string; status: string };

export function ExternalMediaPanel() {
  const [sessions, setSessions] = useState<ExternalSession[]>([]);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanned, setScanned] = useState(false);
  const [systemStatus, setSystemStatus] = useState(getSystemMediaStatus);
  useEffect(() => {
    const update = () => setSystemStatus(getSystemMediaStatus());
    window.addEventListener('onyx-system-media-status', update);
    update();
    return () => window.removeEventListener('onyx-system-media-status', update);
  }, []);
  async function refresh() {
    if (!isTauri()) return;
    setBusy(true);
    try {
      const found = await invoke<ExternalSession[]>('music_external_sessions');
      setSessions(found); setScanned(true); setMessage('');
    } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  }
  async function control(id: string, action: string) {
    setBusy(true);
    try {
      const accepted = await invoke<boolean>('music_external_control', { id, action });
      setMessage(accepted ? 'Command sent to the player.' : 'This player declined the command.');
      if (accepted) {
        const found = await invoke<ExternalSession[]>('music_external_sessions');
        setSessions(found);
      }
    } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  }
  return <details className="gcc-card">
    <summary className="cursor-pointer text-sm font-semibold">Other media players</summary>
    <div className="mt-3 space-y-3 text-sm">
      <p className="text-neutral-400">Find players exposed by your operating system and control them here.</p>
      <p role="status" className="text-xs text-neutral-400">{systemStatus}</p>
      <button className="gcc-button" disabled={busy || !isTauri()} onClick={() => void refresh()}>
        <RefreshCw size={15} /> Find players
      </button>
      {scanned && !sessions.length && <p className="text-neutral-400">No available media sessions found.</p>}
      {sessions.map(session => <div key={session.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-3">
        <div className="min-w-0">
          <strong className="block truncate">{session.title || session.id}</strong>
          <span className="text-xs text-neutral-400">{[session.artist, session.status].filter(Boolean).join(' · ')}</span>
        </div>
        <div className="flex gap-2">
          <button className="gcc-button" disabled={busy} aria-label="Previous track" onClick={() => void control(session.id, 'previous')}><SkipBack size={15} /></button>
          <button className="gcc-button" disabled={busy} aria-label={session.status === 'Playing' ? 'Pause' : 'Play'}
            onClick={() => void control(session.id, session.status === 'Playing' ? 'pause' : 'play')}>
            {session.status === 'Playing' ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button className="gcc-button" disabled={busy} aria-label="Next track" onClick={() => void control(session.id, 'next')}><SkipForward size={15} /></button>
        </div>
      </div>)}
      {message && <p role="status" className="text-neutral-300">{message}</p>}
    </div>
  </details>;
}
