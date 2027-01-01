import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Activity, CheckCircle2, CircleHelp, RefreshCw, Wrench } from 'lucide-react';

type Status = 'healthy' | 'attention' | 'broken' | 'not_installed' | 'unknown';
interface Health {
  id: string;
  title: string;
  status: Status;
  reason: string;
  provider: string;
  can_relink: boolean;
  can_request_steam_verify: boolean;
}

const labels: Record<Status, string> = {
  healthy: 'Healthy', attention: 'Needs attention', broken: 'Broken',
  not_installed: 'Not installed', unknown: 'Unknown',
};
const colors: Record<Status, string> = {
  healthy: 'text-emerald-300', attention: 'text-amber-300', broken: 'text-rose-300',
  not_installed: 'text-neutral-400', unknown: 'text-amber-300',
};

export function GameHealthPanel({ onChanged, onRescan }: {
  onChanged: () => Promise<void>;
  onRescan: () => Promise<void>;
}) {
  const [entries, setEntries] = useState<Health[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [path, setPath] = useState('');

  const load = useCallback(async () => {
    setEntries(await invoke<Health[]>('check_game_health'));
  }, []);
  useEffect(() => {
    setBusy(true);
    void load().catch(e => setError(String(e))).finally(() => setBusy(false));
  }, [load]);

  async function action(work: () => Promise<void>, success = '') {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await work();
      setMessage(success);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  async function relink(id: string) {
    await invoke('relink_game', { id, path: path.trim() });
    setEditing(null);
    setPath('');
    await onChanged();
    await load();
  }

  const visible = entries.filter(e => showAll || (e.status !== 'healthy' && e.status !== 'not_installed'));
  const issues = entries.filter(e => e.status !== 'healthy' && e.status !== 'not_installed').length;
  return <section className="gcc-card space-y-4" aria-labelledby="game-health-title" aria-busy={busy}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="game-health-title" className="flex items-center gap-2 text-lg font-bold text-white"><Activity size={19} /> Game health & repair</h2>
        <p className="mt-1 text-sm text-neutral-400">Check installation paths and reconnect moved manual games. Store clients verify file integrity.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="gcc-btn" disabled={busy} onClick={() => void action(load, 'Health check complete.')}><RefreshCw size={15} /> Check paths</button>
        <button className="gcc-btn" disabled={busy} onClick={() => void action(async () => { await onRescan(); await load(); }, 'Library rescan complete.')}><RefreshCw size={15} /> Rescan library</button>
      </div>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-y border-white/10 py-2 text-sm">
      <span className="text-neutral-300">{entries.length} games checked · {issues} need attention</span>
      <label className="flex items-center gap-2 text-neutral-300"><input type="checkbox" checked={showAll} onChange={e => setShowAll(e.target.checked)} /> Show all games</label>
    </div>
    {error && <p role="alert" className="gcc-alert gcc-alert-err">{error}</p>}
    {message && <p role="status" className="text-sm text-neutral-300">{message}</p>}
    {!busy && !visible.length && <p role="status" className="flex items-center gap-2 text-sm text-emerald-300"><CheckCircle2 size={16} /> {entries.length ? 'No installation path issues found.' : 'No games to check yet.'}</p>}
    <div className="max-h-[32rem] space-y-2 overflow-y-auto">
      {visible.map(entry => <article key={entry.id} className="gcc-card-subtle space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-white">{entry.title}</h3>
          <span className={`flex items-center gap-1.5 text-xs font-semibold ${colors[entry.status]}`}>
            {entry.status === 'healthy' ? <CheckCircle2 size={14} /> : <CircleHelp size={14} />} {labels[entry.status]}
          </span>
        </div>
        <p className="text-sm text-neutral-400">{entry.reason}</p>
        {(entry.can_request_steam_verify || (entry.status !== 'healthy' && entry.status !== 'not_installed')) && <div className="flex flex-wrap gap-2">
          {entry.can_relink && <button className="gcc-btn" disabled={busy} onClick={() => { setEditing(editing === entry.id ? null : entry.id); setPath(''); }}><Wrench size={14} /> Locate executable</button>}
          {entry.can_request_steam_verify && <button className="gcc-btn" disabled={busy} onClick={() => void action(() => invoke<void>('request_steam_verify', { id: entry.id }), 'Verification requested from Steam. Check Steam for progress.')}><Wrench size={14} /> Request Steam verification</button>}
          {!entry.can_relink && entry.status !== 'healthy' && ['steam', 'epic', 'heroic'].includes(entry.provider) && <button className="gcc-btn" disabled={busy} onClick={() => void action(
            () => invoke<void>(entry.provider === 'steam' ? 'open_steam_library' : entry.provider === 'epic' ? 'open_epic_launcher' : 'open_heroic_launcher'),
            'Store client opened. Use its repair option, then rescan here.'
          )}>Open {entry.provider === 'steam' ? 'Steam' : entry.provider === 'epic' ? 'Epic' : 'Heroic'}</button>}
          {!entry.can_relink && entry.status !== 'healthy' && <span className="text-xs text-neutral-400">Use your store client’s verify or repair option, then rescan.</span>}
        </div>}
        {editing === entry.id && <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); void action(() => relink(entry.id), 'Game relinked.'); }}>
          <input aria-label="Full executable path" className="gcc-control min-w-0 flex-1 px-3 py-2 text-sm" value={path} onChange={e => setPath(e.target.value)} placeholder="Full path to the game executable" required />
          <button className="gcc-btn gcc-btn-primary" disabled={busy || !path.trim()}>Relink</button>
        </form>}
      </article>)}
    </div>
  </section>;
}
