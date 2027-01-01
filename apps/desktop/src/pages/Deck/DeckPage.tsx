import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioLines, ChevronLeft, ChevronRight, Circle, Gamepad2, Grid2X2, Mic, Music, Pencil, Radio, Settings2, Square, Tv, VolumeX, type LucideIcon } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useVoiceControllerContext } from '../../features/voice/VoiceProvider';
import { mediaService } from '../../services/mediaService';
import { useGameStore } from '../../stores/useGameStore';
import { useMusicStore } from '../../stores/useMusicStore';
import { actionLabels, deckColors, deckStorageKey, emptyKey, iconChoices, newProfile, parseDeck, type DeckAction, type DeckKey } from './deckModel';
import './deck.css';

const icons: Record<DeckAction, LucideIcon> = {
  empty: Square, record: Circle, stream: Radio, scene: Tv, launch: Gamepad2,
  mic: Mic, deafen: VolumeX, music: Music, next: ChevronRight, previous: ChevronLeft, navigate: Grid2X2, application: Square,
};
const pages: Record<string, string> = {
  home: 'Home', library: 'Library', profiles: 'Game details', performance: 'Performance',
  streaming: 'Broadcast', audio: 'Audio', communication: 'Social', settings: 'Settings',
};
const shortcuts = ['1','2','3','4','5','6','7','8','9','0','-','='];
const customIcons: Record<string, LucideIcon> = {
  gamepad: Gamepad2, audio: AudioLines, radio: Radio, music: Music, scene: Tv, record: Circle, grid: Grid2X2,
};

export function DeckPage() {
  const [data, setData] = useState(() => parseDeck(localStorage.getItem(deckStorageKey)));
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState<DeckKey>(emptyKey);
  const [notice, setNotice] = useState('');
  const [profileName, setProfileName] = useState('');
  const [controller, setController] = useState(false);
  const [phoneOrigin, setPhoneOrigin] = useState('');
  const [phonePair, setPhonePair] = useState<{ url: string; qr: string } | null>(null);
  const [phoneStarting, setPhoneStarting] = useState(false);
  const mounted = useRef(true);
  const [pending, setPending] = useState<{ message: string; run: () => Promise<void> } | null>(null);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const games = useGameStore(s => s.games);
  const session = useGameStore(s => s.activeSession);
  const sessionGame = session && (session.status === 'running' || session.status === 'client_handoff') ? session.game_id : null;
  const lastSessionGame = useRef<string | null>(null);
  const launch = useGameStore(s => s.launchCurrentGame);
  const navigate = useGameStore(s => s.setActiveTab);
  const { voice } = useVoiceControllerContext();
  const profile = data.profiles.find(p => p.id === data.active)!;
  const labels = profile.keys.map(k => k.action === 'empty' ? '' : (k.label || actionLabels[k.action]).slice(0, 80));
  const labelSignature = JSON.stringify(labels);

  useEffect(() => {
    if (lastSessionGame.current === sessionGame) return;
    lastSessionGame.current = sessionGame;
    if (!sessionGame) return;
    setData(d => {
      const match = d.profiles.find(p => p.gameId === sessionGame);
      return match ? { ...d, active: match.id } : d;
    });
  }, [sessionGame]);

  useEffect(() => {
    try { localStorage.setItem(deckStorageKey, JSON.stringify(data)); }
    catch { setNotice('Deck changes could not be saved on this device.'); }
  }, [data]);

  function updateKey(index: number, key: DeckKey) {
    setData(d => ({ ...d, profiles: d.profiles.map(p => p.id === d.active
      ? { ...p, keys: p.keys.map((k, i) => i === index ? key : k) } : p) }));
  }
  const execute = useCallback(async (key: DeckKey) => {
    if (running.current) return;
    running.current = true; setBusy(true); setNotice('');
    try {
      switch (key.action) {
        case 'empty': return;
        case 'navigate':
          if (!Object.prototype.hasOwnProperty.call(pages, key.value)) throw Error('Choose a valid page.');
          navigate(key.value); return;
        case 'launch': {
          const game = games.find(g => g.id === key.value && g.is_installed);
          if (!game) throw Error('This game is no longer installed.');
          const outcome = await launch(game.id);
          if (outcome.status === 'failed') throw Error(outcome.reason);
          setNotice('Launch requested for ' + game.title); return;
        }
        case 'application':
          await invoke('deck_launch_application', { path: key.value }); setNotice('Application launched.'); return;
        case 'mic':
        case 'deafen':
          if (voice.status !== 'connected') throw Error('Join a voice room first.');
          if (key.action === 'mic') await voice.toggleMute(); else await voice.toggleDeafen();
          setNotice('Voice control updated.'); return;
        case 'music': useMusicStore.getState().togglePlay(); break;
        case 'next': useMusicStore.getState().next(); break;
        case 'previous': useMusicStore.getState().prev(); break;
        case 'record':
        case 'stream':
        case 'scene': {
          const { host, port } = await mediaService.obsConnection();
          const obs = await mediaService.obsOverview(port, '', host);
          if (!obs.connected) throw Error('Connect OBS in Broadcast first.');
          const action = key.action === 'scene' ? 'set_scene' : key.action === 'record'
            ? (obs.recording_active ? 'stop_record' : 'start_record')
            : (obs.streaming_active ? 'stop_stream' : 'start_stream');
          if (key.action === 'scene' && !obs.scenes.includes(key.value)) throw Error('This OBS scene is unavailable.');
          const perform = async () => {
            await mediaService.obsControl(action, port, '', key.action === 'scene' ? key.value : undefined, host);
            setNotice('OBS action completed.');
          };
          if (action === 'start_stream' || action === 'stop_stream' || action === 'stop_record') {
            setPending({ message: action.replace(/_/g, ' ') + '?', run: perform }); return;
          }
          await perform(); return;
        }
      }
      setNotice('Music control sent.');
    } catch (error) { setNotice(error instanceof Error ? error.message : String(error)); }
    finally { running.current = false; setBusy(false); }
  }, [games, launch, navigate, voice]);
  const executeRef = useRef(execute);
  executeRef.current = execute;
  const remoteRef = useRef({ profile, pending });
  remoteRef.current = { profile, pending };
  useEffect(() => {
    mounted.current = true;
    if (!isTauri()) return () => { mounted.current = false; };
    let disposed = false;
    let stop: (() => void) | undefined;
    void listen<number>('onyx-deck-press', event => {
      const { profile: current, pending: confirmation } = remoteRef.current;
      if (!confirmation && Number.isInteger(event.payload) && event.payload >= 0 && event.payload < 12) {
        void executeRef.current(current.keys[event.payload]);
      }
    }).then(unlisten => { if (disposed) unlisten(); else stop = unlisten; }).catch(() => {});
    return () => {
      mounted.current = false; disposed = true; stop?.();
      void invoke('deck_stop_phone').catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (phonePair) void invoke('deck_update_phone', { labels: JSON.parse(labelSignature) }).catch(e => setNotice(String(e)));
  }, [phonePair, labelSignature]);
  async function startPhone() {
    setPhoneStarting(true); setNotice('');
    try {
      const result = await invoke<{ url: string; qr: string }>('deck_start_phone', { publicUrl: phoneOrigin, labels });
      if (!mounted.current) { await invoke('deck_stop_phone'); return; }
      setPhonePair(result);
    } catch (error) { setNotice(String(error)); }
    finally { if (mounted.current) setPhoneStarting(false); }
  }
  async function stopPhone() {
    try { await invoke('deck_stop_phone'); setPhonePair(null); setNotice('Phone pairing stopped.'); }
    catch (error) { setNotice(String(error)); }
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (editing !== null || pending || e.repeat || e.ctrlKey || e.altKey || e.metaKey ||
        (e.target instanceof HTMLElement && e.target.closest('input,select,textarea,[contenteditable]'))) return;
      const i = shortcuts.indexOf(e.key);
      if (i >= 0) { e.preventDefault(); void execute(profile.keys[i]); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, pending, profile, execute]);
  useEffect(() => {
    if (!controller || editing !== null || pending) return;
    const held = new Set<number>();
    let frame: number;
    function poll() {
      const pad = navigator.getGamepads?.().find(p => p?.connected);
      if (!pad) held.clear();
      pad?.buttons.slice(0, 12).forEach((button, i) => {
        if (button.pressed && !held.has(i)) { held.add(i); void executeRef.current(profile.keys[i]); }
        else if (!button.pressed) held.delete(i);
      });
      frame = requestAnimationFrame(poll);
    }
    frame = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(frame);
  }, [controller, editing, pending, profile]);

  function openEditor(i: number) { setDraft({ ...profile.keys[i] }); setEditing(i); setNotice(''); }
  function addProfile() {
    const name = profileName.trim().slice(0, 40);
    if (!name) return;
    const p = newProfile(name);
    setData(d => ({ ...d, active: p.id, profiles: [...d.profiles, p] })); setProfileName(''); setEditing(null);
  }
  return <main className="onyx-deck">
    <header className="deck-header"><div><span className="deck-eyebrow"><AudioLines size={15}/> CONTROL SURFACE</span>
      <h1>ONYX Deck</h1><p>One-touch controls for your games, audio and broadcast.</p></div>
      <button className="deck-edit-toggle" onClick={() => openEditor(0)}><Pencil size={16}/> Edit keys</button></header>
    <section className="deck-toolbar" aria-label="Deck profiles">
      <label>Layout <select value={data.active} onChange={e => { setData(d => ({ ...d, active: e.target.value })); setEditing(null); }}>
        {data.profiles.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select></label>
      <form onSubmit={e => { e.preventDefault(); addProfile(); }}>
        <input aria-label="New layout name" placeholder="New layout name" maxLength={40} value={profileName} onChange={e => setProfileName(e.target.value)}/>
        <button disabled={!profileName.trim()}>Add layout</button>
      </form>
      {data.profiles.length > 1 && <button onClick={() => {
        const remaining = data.profiles.filter(p => p.id !== data.active);
        setData(d => ({ ...d, profiles: remaining, active: remaining[0].id })); setEditing(null);
      }}>Delete layout</button>}
      <label className="deck-controller"><input type="checkbox" checked={controller} onChange={e => setController(e.target.checked)}/> Controller keys</label>
    </section>
    <div className="deck-profile-link">
      <label>Use this layout for <select value={profile.gameId ?? ''} onChange={e => {
        const gameId = e.target.value || undefined;
        setData(d => ({ ...d, profiles: d.profiles.map(p => p.id === d.active ? { ...p, gameId }
          : gameId && p.gameId === gameId ? { ...p, gameId: undefined } : p) }));
      }}>
        <option value="">Any game</option>
        {games.filter(g => g.is_installed).map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
      </select></label>
    </div>
    <div className="deck-grid">{profile.keys.map((key, i) => {
      const Icon = customIcons[key.icon ?? 'auto'] ?? icons[key.action];
      return <div className={'deck-slot ' + (editing === i ? 'selected' : '')} key={i} style={{ '--key-color': key.color } as React.CSSProperties}>
        <button className="deck-trigger" disabled={busy || key.action === 'empty'} onClick={() => void execute(key)}>
          <small>{shortcuts[i]}</small><Icon size={28} strokeWidth={1.7}/><strong>{key.label || actionLabels[key.action]}</strong>
        </button>
        <button className="deck-pencil" aria-label={'Edit key ' + (i + 1)} onClick={() => openEditor(i)}><Pencil size={14}/></button>
      </div>;
    })}</div>
    {editing !== null && <section className="deck-editor" aria-label="Edit deck key">
      <h2><Settings2 size={18}/> Key {shortcuts[editing]}</h2>
      <label>Action <select value={draft.action} onChange={e => {
        const action = e.target.value as DeckAction;
        setDraft(d => ({ ...d, action, value: action === 'navigate' ? 'home' : '', label: actionLabels[action] }));
      }}>{Object.entries(actionLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      {draft.action === 'launch' && <label>Game <select value={draft.value} onChange={e => setDraft({ ...draft, value: e.target.value })}>
        <option value="">Select installed game</option>{games.filter(g => g.is_installed).map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
      </select></label>}
      {draft.action === 'navigate' && <label>Page <select value={draft.value} onChange={e => setDraft({ ...draft, value: e.target.value })}>
        {Object.entries(pages).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>}
      {draft.action === 'scene' && <label>OBS scene name <input value={draft.value} onChange={e => setDraft({ ...draft, value: e.target.value })}/></label>}
      {draft.action === 'application' && <label>Application path <input value={draft.value} onChange={e => setDraft({ ...draft, value: e.target.value })}/></label>}
      <label>Button label <input maxLength={40} value={draft.label} onChange={e => setDraft({ ...draft, label: e.target.value })}/></label>
      <label>Button icon <select value={draft.icon ?? 'auto'} onChange={e => setDraft({ ...draft, icon: e.target.value as DeckKey['icon'] })}>
        {iconChoices.map(icon => <option key={icon} value={icon}>{icon}</option>)}
      </select></label>
      <div className="deck-colors" aria-label="Button color">{deckColors.map(color => <button key={color} style={{ background: color }} aria-label={color} aria-pressed={draft.color === color} onClick={() => setDraft({ ...draft, color })}/>)}</div>
      <button onClick={() => { if (['launch','scene','application'].includes(draft.action) && !draft.value.trim()) { setNotice('Choose a target first.'); return; } updateKey(editing, draft); setEditing(null); setNotice('Key saved.'); }}>Save key</button>
      <button onClick={() => { updateKey(editing, emptyKey()); setEditing(null); }}>Clear key</button>
      <button onClick={() => setEditing(null)}>Cancel</button>
    </section>}
    {pending && <section className="deck-editor" role="alert"><strong>Confirm {pending.message}</strong>
      <button onClick={() => { const run = pending.run; setPending(null); setBusy(true); void run().catch(e => setNotice(String(e))).finally(() => setBusy(false)); }}>Confirm</button>
      <button onClick={() => setPending(null)}>Cancel</button></section>}
    <section className="deck-phone">
      <h2>Phone control</h2>
      <p>Connect through your own HTTPS reverse proxy to 127.0.0.1:47839. Keep Deck open while using your phone.</p>
      {phonePair ? <>
        <img alt="Scan to pair your phone" width={160} height={160} src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(phonePair.qr)}/>
        <p>Scan within five minutes. This code can be used once.</p>
        <button onClick={() => void stopPhone()}>Stop pairing</button>
      </> : <form onSubmit={e => { e.preventDefault(); void startPhone(); }}>
        <label>HTTPS origin <input type="url" required placeholder="https://deck.example.com" value={phoneOrigin} onChange={e => setPhoneOrigin(e.target.value)}/></label>
        <button disabled={phoneStarting || !isTauri()}>Generate pairing QR</button>
      </form>}
    </section>
    <p role="status" className="deck-notice">{notice || 'Edit any key with its pencil. Keyboard shortcuts work while this page is open.'}</p>
  </main>;
}
