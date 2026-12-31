import { useEffect, useState, type FormEvent } from 'react';
import { Plus, ShieldCheck } from 'lucide-react';
import { squadAction, type OnlineSquad, type OnlineVoiceRoom } from '../../services/onlineVoice';
import { communicationService } from '../../services/communicationService';
import { useCommunicationStore } from '../../stores/useCommunicationStore';

export function SquadManager({ onChanged }: { onChanged: () => void }) {
  const account = useCommunicationStore(s => s.profile);
  const [squads, setSquads] = useState<OnlineSquad[]>([]);
  const [rooms, setRooms] = useState<Omit<OnlineVoiceRoom, 'participants'>[]>([]);
  const [squad, setSquad] = useState('');
  const [room, setRoom] = useState('');
  const [action, setAction] = useState<'create' | 'room' | 'add' | 'remove' | 'grant' | 'revoke'>('create');
  const [value, setValue] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    if (!account) return;
    void Promise.all([
      squadAction('list', '').then(result => (result as { squads: OnlineSquad[] }).squads),
      communicationService.api<{ rooms: Omit<OnlineVoiceRoom, 'participants'>[] }>('GET', '/v1/voice/rooms').then(result => result.rooms),
    ]).then(([nextSquads, nextRooms]) => {
      if (!active) return;
      setSquads(nextSquads); setRooms(nextRooms);
    }).catch(error => { if (active) setNotice(String(error)); });
    return () => { active = false; };
  }, [account?.id, revision]);
  const owned = squads.filter(s => s.ownerId === account?.id);
  const ownedRooms = rooms.filter(r => r.squadId === squad);
  const needsRoom = action === 'grant' || action === 'revoke';
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !value.trim() || (action !== 'create' && !squad) || (needsRoom && !room)) return;
    setBusy(true); setNotice('');
    try {
      if (needsRoom) {
        await communicationService.api(action === 'grant' ? 'POST' : 'DELETE',
          '/v1/squads/' + encodeURIComponent(squad) + '/rooms/' + encodeURIComponent(room) + '/members/' + encodeURIComponent(value.trim()));
      } else {
        await squadAction(action, value.trim(), squad || undefined);
      }
      setValue(''); setNotice('Changes saved.'); setRevision(n => n + 1); onChanged();
    } catch (error) { setNotice(String(error)); }
    finally { setBusy(false); }
  }
  return <div className="vs-manager">
    <p className="vs-muted">{squads.length} squad{squads.length === 1 ? '' : 's'} available</p>
    <div className="vs-squad-list">{squads.map(s => <div key={s.id}><ShieldCheck size={15}/><span>{s.name}</span>{s.ownerId === account?.id && <small>Owner</small>}</div>)}</div>
    <details open={squads.length === 0 ? true : undefined}>
      <summary><Plus size={15}/> Manage squads</summary>
      <form onSubmit={submit}>
        <label>Action<select value={action} onChange={e => { setAction(e.target.value as typeof action); setValue(''); setNotice(''); }}>
          <option value="create">Create squad</option><option value="room">Create voice room</option>
          <option value="add">Add member</option><option value="remove">Remove member</option>
          <option value="grant">Grant room access</option><option value="revoke">Revoke room access</option>
        </select></label>
        {action !== 'create' && <label>Owned squad<select required value={squad} onChange={e => { setSquad(e.target.value); setRoom(''); }}>
          <option value="">Choose squad</option>{owned.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
        {needsRoom && <label>Room<select required value={room} onChange={e => setRoom(e.target.value)}>
          <option value="">Choose room</option>{ownedRooms.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>}
        <label>{action === 'create' || action === 'room' ? 'Name' : 'Username'}
          <input required maxLength={action === 'create' || action === 'room' ? 64 : 32} value={value}
            placeholder={action === 'create' ? 'Squad name' : action === 'room' ? 'Room name' : 'Onyx username'}
            onChange={e => setValue(e.target.value)}/></label>
        <button className="vs-secondary" disabled={busy || !value.trim() || (action !== 'create' && !squad) || (needsRoom && !room)}>
          {busy ? 'Saving…' : 'Save changes'}</button>
      </form>
    </details>
    {notice && <p role="status" className="vs-notice">{notice}</p>}
  </div>;
}
