import { useEffect, useRef, useState } from 'react';
import { Copy, Headphones, Mic, MicOff, MonitorUp, PhoneOff, QrCode, Users, VolumeX } from 'lucide-react';
import { useRoomStore } from '../../stores/useRoomStore';
import { roomCommands } from '../../services/roomClient';

export function RoomPanel() {
  const room = useRoomStore();
  const [name, setName] = useState('Player');
  const [address, setAddress] = useState('http://127.0.0.1:47831');
  const [code, setCode] = useState('');
  const [steamId, setSteamId] = useState('');
  const [ownSteamId, setOwnSteamId] = useState('');
  const [steamKey, setSteamKey] = useState('');
  const [friends, setFriends] = useState<{ steamid: string; personaname: string }[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [notice, setNotice] = useState('');
  const [showQr, setShowQr] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const addressEdited = useRef(false);

  useEffect(() => {
    void roomCommands.suggestedAddress().then(next => {
      if (!addressEdited.current) setAddress(next);
    }).catch(() => {});
  }, []);

  async function copyCode() {
    if (!room.invite) return;
    try { await navigator.clipboard.writeText(room.invite.code); setNotice('Room code copied.'); }
    catch { setNotice('Select and copy the room code below.'); }
  }

  async function readQr(file?: File) {
    if (!file) return;
    try {
      const image = await createImageBitmap(file);
      const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Image processing is unavailable.');
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const gray = new Array<number>(canvas.width * canvas.height);
      for (let i = 0; i < gray.length; i++) gray[i] = Math.round(0.299 * pixels[i * 4] + 0.587 * pixels[i * 4 + 1] + 0.114 * pixels[i * 4 + 2]);
      setCode(await roomCommands.readQr(canvas.width, canvas.height, gray));
      setNotice('QR code loaded. Select Join room to connect.');
    } catch (error) { setNotice(String(error)); }
    if (fileInput.current) fileInput.current.value = '';
  }

  async function inviteSteam() {
    await copyCode();
    try {
      await roomCommands.openSteamChat(steamId.trim());
      setNotice('Steam chat requested. Paste the room code into the chat.');
    } catch (error) { setNotice(String(error)); }
  }

  async function loadFriends() {
    setLoadingFriends(true);
    try {
      setFriends(await roomCommands.steamFriends(steamKey.trim(), ownSteamId.trim()));
      setSteamKey('');
      setNotice('Steam friends loaded.');
    } catch (error) { setNotice(String(error)); }
    finally { setLoadingFriends(false); }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-neutral-800 bg-neutral-900/50 p-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-lg font-bold text-white"><Users className="h-5 w-5 text-cyan-400" /> Voice room</h3>
        <span className="rounded-full bg-amber-950 px-3 py-1 text-xs font-semibold text-amber-300">Experimental legacy relay</span>
        <span className={`rounded-full px-3 py-1 text-xs font-semibold ${room.connected ? 'bg-emerald-950 text-emerald-300' : 'bg-neutral-800 text-neutral-400'}`}>{room.connected ? 'Connected' : 'Disconnected'}</span>
      </div>
      <p className="text-xs text-amber-200/70">This legacy room relay is local-only on this build and is separate from authenticated communication.</p>
      {!room.connected ? (
        <div className="space-y-4">
          <label className="block text-sm text-neutral-300">Display name
            <input value={name} maxLength={32} onChange={e => setName(e.target.value)} className="mt-1 block w-full rounded-lg border border-neutral-700 bg-neutral-950 p-2" />
          </label>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-neutral-800 p-4">
              <h4 className="font-semibold text-white">Host a room</h4>
              <label className="block text-xs text-neutral-400">Address friends can reach
                <input value={address} onChange={e => { addressEdited.current = true; setAddress(e.target.value); }} className="mt-1 block w-full rounded-lg border border-neutral-700 bg-neutral-950 p-2 text-sm text-white" />
              </label>
              <p className="text-xs text-neutral-400">A local address is suggested. Friends outside your network need a reachable relay address.</p>
              <button disabled={room.busy} onClick={() => void room.connect('host', name, address)} className="rounded-lg bg-cyan-400 px-4 py-2 text-sm font-bold text-neutral-950 disabled:opacity-50">Host room</button>
            </div>
            <div className="space-y-2 rounded-xl border border-neutral-800 p-4">
              <h4 className="font-semibold text-white">Join a room</h4>
              <input value={code} onChange={e => setCode(e.target.value)} placeholder="Paste room code" aria-label="Room code" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 p-2 text-sm text-white" />
              <input ref={fileInput} type="file" accept="image/*" className="hidden" onChange={e => void readQr(e.target.files?.[0])} />
              <div className="flex flex-wrap gap-2">
                <button disabled={room.busy || !code.trim()} onClick={() => void room.connect('join', name, code)} className="rounded-lg bg-cyan-400 px-4 py-2 text-sm font-bold text-neutral-950 disabled:opacity-50">Join room</button>
                <button onClick={() => fileInput.current?.click()} className="flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-2 text-sm"><QrCode className="h-4 w-4" /> Read QR image</button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => room.setMuted(!room.muted)} className="flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-2 text-sm">{room.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}{room.muted ? 'Unmute' : 'Mute'}</button>
            <button onClick={() => room.setDeafened(!room.deafened)} className="flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-2 text-sm">{room.deafened ? <VolumeX className="h-4 w-4" /> : <Headphones className="h-4 w-4" />}{room.deafened ? 'Undeafen' : 'Deafen'}</button>
            <button onClick={() => void room.toggleShare()} className="flex items-center gap-2 rounded-lg border border-cyan-700 px-3 py-2 text-sm text-cyan-300"><MonitorUp className="h-4 w-4" />{room.sharing ? 'Stop sharing' : 'Share screen'}</button>
            <button onClick={() => void room.leave()} className="flex items-center gap-2 rounded-lg border border-rose-800 px-3 py-2 text-sm text-rose-300"><PhoneOff className="h-4 w-4" /> Leave</button>
          </div>
          <div className="rounded-xl bg-neutral-950 p-4">
            <p className="mb-2 text-sm font-semibold text-white">{name} · You</p>
            {room.people.map(person => <div key={person.id} className="py-1 text-sm text-neutral-300">{person.name}</div>)}
          </div>
          {room.invite && <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <button onClick={() => void copyCode()} className="flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-2 text-sm"><Copy className="h-4 w-4" /> Copy code</button>
              <button onClick={() => setShowQr(!showQr)} className="flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-2 text-sm"><QrCode className="h-4 w-4" /> {showQr ? 'Hide QR' : 'Show QR'}</button>
            </div>
            <input readOnly value={room.invite.code} aria-label="Invite code" onFocus={e => e.target.select()} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 p-2 text-xs text-neutral-300" />
            {showQr && <img alt="Room invite QR code" className="h-48 w-48 rounded-lg bg-white" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(room.invite.qr)}`} />}
            <div className="flex flex-wrap gap-2">
              <input value={steamId} onChange={e => setSteamId(e.target.value)} placeholder="Friend's Steam ID (17 digits)" aria-label="Steam friend ID" className="min-w-[220px] flex-1 rounded-lg border border-neutral-700 bg-neutral-950 p-2 text-sm" />
              <button disabled={!/^\d{17}$/.test(steamId.trim())} onClick={() => void inviteSteam()} className="rounded-lg border border-neutral-700 px-3 py-2 text-sm disabled:opacity-40">Copy and open Steam chat</button>
            </div>
            <details className="rounded-lg border border-neutral-800 p-3">
              <summary className="cursor-pointer text-sm font-semibold text-neutral-300">Choose from Steam friends</summary>
              <div className="mt-3 space-y-2">
                <p className="text-xs text-neutral-400">Enter your Steam ID and Web API key to load a visible friends list. The key is used for this request and is not saved.</p>
                <input value={ownSteamId} onChange={e => setOwnSteamId(e.target.value)} placeholder="Your 17-digit Steam ID" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 p-2 text-sm" />
                <input type="password" autoComplete="off" value={steamKey} onChange={e => setSteamKey(e.target.value)} placeholder="Steam Web API key" className="w-full rounded-lg border border-neutral-700 bg-neutral-950 p-2 text-sm" />
                <button disabled={loadingFriends || !steamKey.trim() || !/^\d{17}$/.test(ownSteamId.trim())} onClick={() => void loadFriends()} className="rounded-lg border border-cyan-700 px-3 py-2 text-sm text-cyan-300 disabled:opacity-50">Load friends</button>
                {friends.length > 0 && <select aria-label="Choose Steam friend" value={steamId} onChange={e => setSteamId(e.target.value)} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 p-2 text-sm">
                  <option value="">Select a friend</option>
                  {friends.map(friend => <option key={friend.steamid} value={friend.steamid}>{friend.personaname}</option>)}
                </select>}
              </div>
            </details>
          </div>}
        </>
      )}
      {(room.error || notice) && <p role="status" className="text-sm text-neutral-300">{room.error || notice}</p>}
      <p className="text-xs text-neutral-500">Room audio stays connected while you navigate. Peer connections use Google STUN for connection discovery. Internet connections require a reachable relay and compatible peer connections.</p>
    </section>
  );
}
