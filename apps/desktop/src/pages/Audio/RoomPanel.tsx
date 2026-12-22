import { useEffect, useRef, useState } from 'react';
import { AudioLines, Copy, Headphones, Mic, MicOff, MonitorUp, PhoneOff, QrCode, Users, VolumeX } from 'lucide-react';
import { useRoomStore } from '../../stores/useRoomStore';
import { useLocalProfileStore } from '../../stores/useLocalProfileStore';
import { roomCommands } from '../../services/roomClient';

export function RoomPanel() {
  const room = useRoomStore();
  const localUsername = useLocalProfileStore(state => state.username);
  const [name, setName] = useState(() => localUsername || 'Player');
  const [address, setAddress] = useState('http://127.0.0.1:47831');
  const [code, setCode] = useState('');
  const [steamId, setSteamId] = useState('');
  const [notice, setNotice] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [mode, setMode] = useState<'host' | 'join'>('host');
  const fileInput = useRef<HTMLInputElement>(null);
  const addressEdited = useRef(false);

  useEffect(() => {
    void roomCommands.suggestedAddress().then(next => {
      if (!addressEdited.current) setAddress(next);
    }).catch(() => {});
  }, []);

  async function copyCode() {
    if (!room.invite) return;
    try {
      await navigator.clipboard.writeText(room.invite.code);
      setNotice('Room code copied.');
    } catch {
      setNotice('Select and copy the room code shown below.');
    }
  }

  async function readQr(file?: File) {
    if (!file) return;
    try {
      const image = await createImageBitmap(file);
      const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Image processing is unavailable.');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const grayscale = new Array<number>(canvas.width * canvas.height);
      for (let index = 0; index < grayscale.length; index++) {
        grayscale[index] = Math.round(
          0.299 * pixels[index * 4] + 0.587 * pixels[index * 4 + 1] + 0.114 * pixels[index * 4 + 2],
        );
      }
      setCode(await roomCommands.readQr(canvas.width, canvas.height, grayscale));
      setMode('join');
      setNotice('QR code loaded. Select Join room to connect.');
    } catch (error) {
      setNotice(String(error));
    }
    if (fileInput.current) fileInput.current.value = '';
  }

  async function inviteSteam() {
    await copyCode();
    try {
      await roomCommands.openSteamChat(steamId.trim());
      setNotice('Steam chat opened. Paste the room code into the chat.');
    } catch (error) {
      setNotice(String(error));
    }
  }

  async function inviteEpic() {
    await copyCode();
    try {
      await roomCommands.openEpicLauncher();
      setNotice('Epic Games Launcher opened. Paste the room code into your friend chat.');
    } catch (error) {
      setNotice(String(error));
    }
  }

  return (
    <section className="gcc-audio-room-panel" aria-labelledby="gcc-audio-room-title">
      <header className="gcc-audio-room-header">
        <div className="gcc-audio-room-title">
          <span><AudioLines size={17} /></span>
          <div>
            <h2 id="gcc-audio-room-title">Voice room</h2>
            <p>Connect with friends using a room code or QR</p>
          </div>
        </div>
        <span className="gcc-audio-experimental">Experimental</span>
      </header>

      {!room.connected ? (
        <>
          <label className="gcc-room-name-field">
            Display name
            <input value={name} maxLength={32} onChange={event => setName(event.target.value)} />
          </label>
          <div className="gcc-room-mode-switch" role="group" aria-label="Room action">
            <button type="button" aria-pressed={mode === 'host'} onClick={() => setMode('host')}>Host a room</button>
            <button type="button" aria-pressed={mode === 'join'} onClick={() => setMode('join')}>Join a room</button>
          </div>
          <div className="gcc-room-form-body">
            {mode === 'host' ? (
              <>
                <label className="gcc-room-address-field">
                  Address friends can reach
                  <input value={address} onChange={event => {
                    addressEdited.current = true;
                    setAddress(event.target.value);
                  }} />
                </label>
                <p className="gcc-room-form-note">A local address is suggested. Friends outside your network need a reachable relay address.</p>
                <button className="gcc-room-primary-button" disabled={room.busy || !name.trim()} onClick={() => void room.connect('host', name.trim(), address.trim())}>
                  <Headphones size={15} /> {room.busy ? 'Connecting…' : 'Start voice room'}
                </button>
              </>
            ) : (
              <>
                <label className="gcc-room-address-field">
                  Room invite code
                  <input className="gcc-room-code-field" value={code} onChange={event => setCode(event.target.value)} placeholder="Paste a room code" />
                </label>
                <input ref={fileInput} className="gcc-room-qr-input" type="file" accept="image/*" onChange={event => void readQr(event.target.files?.[0])} />
                <div className="flex flex-wrap gap-2">
                  <button className="gcc-room-primary-button" disabled={room.busy || !code.trim() || !name.trim()} onClick={() => void room.connect('join', name.trim(), code.trim())}>
                    <Users size={15} /> {room.busy ? 'Connecting…' : 'Join voice room'}
                  </button>
                  <button className="gcc-room-secondary-button" onClick={() => fileInput.current?.click()}>
                    <QrCode size={15} /> Read QR image
                  </button>
                </div>
                <p className="gcc-room-form-note">Room codes are handled locally by the experimental relay. Share them only with people you trust.</p>
              </>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="gcc-room-connected-card" role="status">
            <div>
              <span className="gcc-room-live-icon"><AudioLines size={17} /></span>
              <div>
                <strong>Voice connection active</strong>
                <p>Connected as {name || localUsername || 'Player'} · {room.people.length + 1} {room.people.length === 0 ? 'person' : 'people'} in room</p>
              </div>
            </div>
            <div className="gcc-room-controls">
              <button className="gcc-room-secondary-button" aria-pressed={room.muted} onClick={() => room.setMuted(!room.muted)}>
                {room.muted ? <MicOff size={15} /> : <Mic size={15} />}{room.muted ? 'Unmute' : 'Mute'}
              </button>
              <button className="gcc-room-secondary-button" aria-pressed={room.deafened} onClick={() => room.setDeafened(!room.deafened)}>
                <VolumeX size={15} />{room.deafened ? 'Undeafen' : 'Deafen'}
              </button>
              <button className="gcc-room-secondary-button" aria-pressed={room.sharing} onClick={() => void room.toggleShare()}>
                <MonitorUp size={15} />{room.sharing ? 'Stop sharing' : 'Share screen'}
              </button>
              <button className="gcc-room-danger-button" onClick={() => void room.leave()}>
                <PhoneOff size={15} /> Leave room
              </button>
            </div>
          </div>

          {room.invite && (
            <div className="gcc-room-invite-card">
              <div className="gcc-room-invite-heading"><Users size={16} /> Invite people</div>
              <div className="gcc-room-invite-row">
                <input readOnly value={room.invite.code} aria-label="Room invite code" onFocus={event => event.target.select()} />
                <button className="gcc-room-secondary-button" onClick={() => void copyCode()}><Copy size={14} /> Copy</button>
                <button className="gcc-room-secondary-button" onClick={() => setShowQr(!showQr)}><QrCode size={14} /> {showQr ? 'Hide QR' : 'Show QR'}</button>
              </div>
              {showQr && <img alt="Room invite QR code" className="gcc-room-qr-preview" src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(room.invite.qr)} />}
              <details className="gcc-room-platform-invites">
                <summary>Share through Steam or Epic</summary>
                <p>GCC doesn’t import store friend lists. Open a client where you’re signed in, choose a friend, and send the room code.</p>
                <label>
                  Friend’s Steam ID
                  <input className="gcc-room-code-field" value={steamId} onChange={event => setSteamId(event.target.value)} placeholder="17-digit Steam ID" inputMode="numeric" />
                </label>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button disabled={!/^\d{17}$/.test(steamId.trim())} onClick={() => void inviteSteam()} className="gcc-room-secondary-button disabled:opacity-40">Copy and open Steam chat</button>
                  <button className="gcc-room-secondary-button" onClick={() => void inviteEpic()}>
                    Open Epic Games Launcher
                  </button>
                </div>
              </details>
            </div>
          )}
        </>
      )}

      {(room.error || notice) && <p role="status" className="gcc-room-error">{room.error || notice}</p>}
      <p className="gcc-room-form-note">Peer audio uses the legacy room relay and Google STUN for connection discovery. Internet calls require a reachable relay and compatible peer connections.</p>
    </section>
  );
}
