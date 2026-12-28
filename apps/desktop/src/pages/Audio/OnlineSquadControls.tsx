import { useEffect, useState, type FormEvent } from 'react';
import { squadAction, type OnlineSquad } from '../../services/onlineVoice';
import { useCommunicationStore } from '../../stores/useCommunicationStore';

export function OnlineSquadControls({ onChanged }: { onChanged: () => void }) {
  const account = useCommunicationStore(s => s.profile);
  const [squads, setSquads] = useState<OnlineSquad[]>([]);
  const [selected, setSelected] = useState('');
  const [action, setAction] = useState<'create' | 'room' | 'add' | 'remove'>('create');
  const [value, setValue] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    if (account) void squadAction('list', '').then(result => {
      if (active) setSquads((result as { squads: OnlineSquad[] }).squads);
    }).catch(error => { if (active) setMessage(String(error)); });
    return () => { active = false; };
  }, [account, revision]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setMessage('');
    try {
      await squadAction(action, value.trim(), selected || undefined);
      setValue(''); setMessage('Saved.'); setRevision(n => n + 1); onChanged();
    } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  }
  if (!account) return <p className="voice-notice">Sign in using Online sync to access your squad rooms.</p>;
  return <details className="voice-listener-menu"><summary>Manage squads</summary>
    <form onSubmit={submit} className="flex flex-wrap gap-2 p-3">
      <select aria-label="Squad action" value={action} onChange={e => setAction(e.target.value as typeof action)}>
        <option value="create">Create squad</option><option value="room">Create room</option>
        <option value="add">Add member</option><option value="remove">Remove member</option>
      </select>
      {action !== 'create' && <select aria-label="Owned squad" value={selected} onChange={e => setSelected(e.target.value)} required>
        <option value="">Choose squad</option>{squads.filter(s => s.ownerId === account.id).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>}
      <input aria-label="Name" value={value} onChange={e => setValue(e.target.value)} maxLength={64} required
        placeholder={action === 'add' || action === 'remove' ? 'Username' : 'Name'}/>
      <button disabled={busy || (action !== 'create' && !selected)}>Save</button>
      {message && <p role="status">{message}</p>}
    </form>
  </details>;
}
