import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { useDialogs } from '../../components/dialogs/DialogProvider';
import { communicationService } from '../../services/communicationService';
import { numericId, type SharedActivity } from '../../services/socialActivity';

type Friend = { requester_id: string; addressee_id: string; state: string; display_name: string };
export function FriendActivity({ friends, userId }: { friends: Friend[]; userId: string }) {
  const dialogs = useDialogs();
  const [activities, setActivities] = useState<Record<string, SharedActivity | null>>({});
  const [notice, setNotice] = useState('');
  useEffect(() => {
    let canceled = false;
    const refresh = () => {
      const ids = friends.filter(f => f.state === 'accepted').map(f => f.requester_id === userId ? f.addressee_id : f.requester_id);
      void Promise.all(ids.map(async id => {
        try { return [id, await communicationService.api<SharedActivity | null>('GET', '/v1/activity/' + id)] as const; }
        catch { return [id, null] as const; }
      })).then(rows => { if (!canceled) setActivities(Object.fromEntries(rows)); });
    };
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => { canceled = true; window.clearInterval(timer); };
  }, [friends, userId]);
  async function join(id: string) {
    try {
      const activity = await communicationService.api<SharedActivity | null>('GET', '/v1/activity/' + id);
      if (!activity?.steam_app_id || !activity.steam_lobby_id || !numericId(activity.steam_app_id) || !numericId(activity.steam_lobby_id)) {
        setNotice('This lobby is no longer available.'); return;
      }
      if (!await dialogs.confirm('Open the Steam lobby for ' + activity.title + '?')) return;
      await invoke('join_steam_lobby', { appId: activity.steam_app_id, lobbyId: activity.steam_lobby_id });
      setNotice('Steam lobby link opened.');
    } catch (error) { setNotice(String(error)); }
  }
  const playing = friends.filter(f => f.state === 'accepted').map(f => {
    const id = f.requester_id === userId ? f.addressee_id : f.requester_id;
    return { id, name: f.display_name, activity: activities[id] };
  }).filter(f => f.activity);
  if (!playing.length && !notice) return null;
  return <section className="gcc-card space-y-3">
    <h3 className="text-base font-semibold">Friends playing</h3>
    {playing.map(({ id, name, activity }) => <div key={id} className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="font-medium">{name}</p><p className="text-sm text-neutral-400">{activity?.title}</p></div>
      {activity?.steam_lobby_id && <button className="gcc-button" onClick={() => void join(id)}>Join Steam lobby</button>}
    </div>)}
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </section>;
}
