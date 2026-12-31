import { useCallback, useEffect, useState } from 'react';
import { communicationService } from '../../services/communicationService';

type Session = { id: string; created_at: string; last_seen_at: string; expires_at: string; current: boolean };

export function AccountSecurityPanel() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [presence, setPresence] = useState<boolean|null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const [active, privacy] = await Promise.all([
      communicationService.api<Session[]>('GET', '/v1/sessions'),
      communicationService.api<{share_presence:boolean}>('GET', '/v1/privacy'),
    ]);
    setSessions(active);
    setPresence(privacy.share_presence);
  }, []);
  useEffect(() => { void load().catch(e => setError(String(e))); }, [load]);
  async function change(action: () => Promise<unknown>) {
    setBusy(true); setError('');
    try { await action(); await load(); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  return <section className="gcc-card space-y-3 p-4">
    <h3 className="gcc-social-section-title">Account security</h3>
    {error && <p role="alert" className="gcc-alert gcc-alert-err">{error}</p>}
    <label className="flex items-center gap-2 text-xs text-neutral-300">
      <input type="checkbox" checked={presence ?? false} disabled={busy || presence === null}
        onChange={e => void change(() => communicationService.api('POST', '/v1/privacy', {share_presence:e.target.checked}))}/>
      Share online status with Onyx friends
    </label>
    <h4 className="pt-1 text-xs font-semibold uppercase tracking-wide text-neutral-400">Active sessions</h4>
    <div className="space-y-2">
      {sessions.map(s => <div key={s.id} className="gcc-card-subtle flex flex-wrap items-center justify-between gap-2 p-2.5 text-xs">
        <div>
          <p className="font-semibold text-neutral-200">{s.current ? 'Current session' : 'Other session'}</p>
          <p className="text-neutral-500">Created {new Date(s.created_at).toLocaleString()}</p>
        </div>
        {!s.current && <button disabled={busy} className="gcc-btn gcc-btn-danger py-1 text-[11px]"
          onClick={() => void change(() => communicationService.api('DELETE', '/v1/sessions/'+s.id))}>Sign out</button>}
      </div>)}
    </div>
    <button disabled={busy} className="gcc-btn py-1.5 text-xs" onClick={() => void change(async () => {})}>Refresh</button>
  </section>;
}
