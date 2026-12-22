import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, AtSign, AudioLines, ChevronDown, CirclePlus, Gamepad2, Gift, Headphones, Image, Mic, MicOff, MoreHorizontal, Phone, Plus, Search, Send, Smile, Users, Video, Volume2, VolumeX } from 'lucide-react';
import { SocialMessage, SocialRoom } from '../../types/social';
import { useGameStore } from '../../stores/useGameStore';
import { useVoiceRoom } from '../../features/voice/useVoiceRoom';

const defaultRooms: SocialRoom[] = [
  { id: 'general', name: 'general', kind: 'text', members: 0 },
  { id: 'screenshots', name: 'screenshots-and-clips', kind: 'text', members: 0 },
  { id: 'squad-chat', name: 'squad-chat', kind: 'text', members: 0 },
  { id: 'voice-duo', name: 'Duo lounge', kind: 'voice', members: 2 },
  { id: 'voice-squad', name: '5-Stack', kind: 'voice', members: 3 },
];
const starter: Record<string, SocialMessage[]> = {
  general: [
    { id:'m1',author:'mika.exe',initials:'M',sentAt:'Today at 7:42 PM',text:'Anyone up for a run later? I’m around after dinner 🎮',tone:'orange' },
    { id:'m2',author:'jules',initials:'J',sentAt:'Today at 7:44 PM',text:'I’m in! We could start in the Duo lounge and see who else joins.',tone:'green' },
    { id:'m3',author:'kisu_player',initials:'K',sentAt:'Today at 7:46 PM',text:'Sounds good. I’ll be on in a few minutes.',tone:'violet' },
  ],
  screenshots: [{ id:'s1',author:'arcade_ash',initials:'A',sentAt:'Today at 6:18 PM',text:'Little photo mode detour from tonight’s session.',tone:'cyan',attachment:{name:'night-drive.png',detail:'PNG image · 2.4 MB'} }],
  'squad-chat': [{ id:'q1',author:'jules',initials:'J',sentAt:'Today at 5:03 PM',text:'Squad chat is open. Drop your game picks here.',tone:'green'}],
};

const friends = [
  { name:'mika.exe', initials:'M', status:'In game', game:'Stardew Valley', tone:'orange' },
  { name:'jules', initials:'J', status:'In game', game:'Hades II', tone:'green' },
  { name:'arcade_ash', initials:'A', status:'Online', game:'', tone:'cyan' },
  { name:'riven', initials:'R', status:'Online', game:'', tone:'pink' },
];

interface VoiceParticipantPresence { identity: string; name: string }
interface VoiceOccupancyResponse { rooms: Array<{ roomName: string; participants: VoiceParticipantPresence[] }> }

export const AudioSoundPage: React.FC = () => {
  const activeSession = useGameStore(state => state.activeSession);
  const [rooms, setRooms] = useState<SocialRoom[]>(() => {
    try { const saved = localStorage.getItem('gcc.social.rooms'); return saved ? JSON.parse(saved) as SocialRoom[] : defaultRooms; } catch { return defaultRooms; }
  });
  const [roomId, setRoomId] = useState('general');
  const [messages, setMessages] = useState<Record<string, SocialMessage[]>>(() => {
    try { const saved = localStorage.getItem('gcc.social.messages'); return saved ? JSON.parse(saved) as Record<string, SocialMessage[]> : starter; } catch { return starter; }
  });
  const [draft, setDraft] = useState('');
  const voice = useVoiceRoom();
  const [soundboardMuted, setSoundboardMuted] = useState(false);
  const [search, setSearch] = useState('');
  const [voiceNotice, setVoiceNotice] = useState('');
  const [voiceOccupancy, setVoiceOccupancy] = useState<Record<string, VoiceParticipantPresence[]>>({});
  const [occupancyLoaded, setOccupancyLoaded] = useState(false);
  const [occupancyUnavailable, setOccupancyUnavailable] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const room = rooms.find(item => item.id === roomId) ?? rooms[0];
  const channelMessages = messages[roomId] ?? [];
  const filteredFriends = useMemo(() => friends.filter(friend => friend.name.toLowerCase().includes(search.toLowerCase())), [search]);

  useEffect(() => { void voice.leave(); }, [roomId]);

  useEffect(() => {
    let active = true;
    const tokenUrl = import.meta.env.VITE_VOICE_TOKEN_URL || 'http://127.0.0.1:8787/token';
    const roomsUrl = `${tokenUrl.replace(/\/token\/?$/, '')}/rooms`;
    const refreshOccupancy = async () => {
      try {
        const response = await fetch(roomsUrl, { signal: AbortSignal.timeout(4500) });
        if (!response.ok) throw new Error('Room presence is unavailable');
        const result = await response.json() as VoiceOccupancyResponse;
        if (!active) return;
        setVoiceOccupancy(Object.fromEntries(result.rooms.map(item => [item.roomName, item.participants])));
        setOccupancyUnavailable(false);
        setOccupancyLoaded(true);
      } catch {
        if (!active) return;
        setOccupancyUnavailable(true);
        setOccupancyLoaded(true);
      }
    };
    void refreshOccupancy();
    const timer = window.setInterval(() => void refreshOccupancy(), 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => { localStorage.setItem('gcc.social.rooms', JSON.stringify(rooms)); }, [rooms]);
  useEffect(() => { localStorage.setItem('gcc.social.messages', JSON.stringify(messages)); }, [messages]);

  const createRoom = () => {
    const name = window.prompt('Room name (letters, numbers, and hyphens):')?.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
    if (!name) return;
    if (rooms.some(item => item.name === name)) { window.alert('A room with that name already exists.'); return; }
    const created: SocialRoom = { id: `local-${Date.now()}`, name, kind: 'text', members: 1 };
    setRooms(current => [...current, created]); setRoomId(created.id);
  };

  const playSound = (kind: 'join' | 'leave' | 'ping' | 'gg' | 'nice' | 'cheer') => {
    if ((kind === 'gg' || kind === 'nice' || kind === 'cheer') && soundboardMuted) return;
    try {
      const AudioContextType = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextType) return;
      const context = new AudioContextType();
      const notes = kind === 'join' ? [523, 784] : kind === 'leave' ? [784, 523] : kind === 'ping' ? [880] : kind === 'gg' ? [660, 880] : kind === 'nice' ? [740, 988] : [523, 659, 784];
      notes.forEach((frequency, index) => {
        const oscillator = context.createOscillator(); const gain = context.createGain();
        oscillator.type = 'sine'; oscillator.frequency.value = frequency; gain.gain.value = 0.07;
        oscillator.connect(gain); gain.connect(context.destination);
        const start = context.currentTime + index * 0.1;
        gain.gain.setValueAtTime(0.07, start); gain.gain.exponentialRampToValueAtTime(0.001, start + 0.13);
        oscillator.start(start); oscillator.stop(start + 0.14);
      });
      window.setTimeout(() => void context.close(), 800);
    } catch { /* Audio may be unavailable until the user interacts with the app. */ }
  };

  const toggleVoice = () => {
    if (voice.status !== 'disconnected') { void voice.leave(); playSound('leave'); }
    else { setVoiceNotice(''); void voice.join(room.id); playSound('join'); }
  };

  const sendMessage = () => {
    const text = draft.trim();
    if (!text || room.kind === 'voice') return;
    const item: SocialMessage = { id: crypto.randomUUID(), author:'kisu_player', initials:'K', sentAt:'Just now', text, tone:'violet' };
    setMessages(current => ({ ...current, [roomId]: [...(current[roomId] ?? []), item] })); setDraft(''); playSound('ping');
  };
  const attachFile = (file?: File) => {
    if (!file) return;
    const item: SocialMessage = { id:crypto.randomUUID(),author:'kisu_player',initials:'K',sentAt:'Just now',text:'Shared an attachment',tone:'violet',attachment:{name:file.name,detail:`${file.type || 'File'} · ${(file.size / 1024 / 1024).toFixed(1)} MB`} };
    setMessages(current => ({...current,[roomId]:[...(current[roomId] ?? []),item]}));
  };

  return <div className="social-view">
    <aside className="social-rooms">
      <div className="social-server-head"><div className="social-server-badge"><Gamepad2 size={19}/></div><div><b>GCC AUDIO &amp; SOUND</b><span>Friends & squad</span></div><ChevronDown size={16}/></div>
      <div className="social-room-scroll">
        <button className="social-category"><span>YOUR MESSAGES</span><CirclePlus size={15}/></button>
        <button className="social-dm"><span className="social-avatar tone-blue">A<i/></span><span>arcade_ash</span><span className="dm-dot"/></button>
        <button className="social-dm"><span className="social-avatar tone-pink">R<i/></span><span>riven</span></button>
        <button className="social-category" onClick={createRoom}><span>TEXT CHANNELS</span><CirclePlus size={15}/></button>
        {rooms.filter(item=>item.kind==='text').map(item=><button key={item.id} onClick={()=>setRoomId(item.id)} className={`social-room-link ${roomId===item.id?'selected':''}`}><span className="room-hash">#</span>{item.name}{item.id==='general'&&<span className="room-unread"/>}</button>)}
        <button className="social-category voice-label"><span>VOICE CHANNELS</span><CirclePlus size={15}/></button>
        {rooms.filter(item=>item.kind==='voice').map(item=>{const participants=voiceOccupancy[item.id]??[];return <div className="voice-room-presence-row" key={item.id}><button onClick={()=>setRoomId(item.id)} className={`social-room-link ${roomId===item.id?'selected':''}`}><AudioLines size={15}/>{item.name}<span className="room-count">{participants.length}</span></button><div className="voice-room-presence">{participants.length?participants.map(participant=><span key={participant.identity} title={participant.identity}>{participant.name} · {participant.identity.split('-').pop()?.slice(-4)}</span>):<span>{occupancyUnavailable?'Presence unavailable':occupancyLoaded?'Empty':'Checking…'}</span>}</div></div>})}
        <button className="create-room" onClick={createRoom}><Plus size={14}/> Create a room</button>
      </div>
      <div className="social-self"><div className="social-avatar tone-violet">K<i className="self-online"/></div><div><b>kisu_player</b><span>Online</span></div><button title="Toggle microphone" onClick={()=>void voice.toggleMute()}>{voice.muted?<MicOff size={17}/>:<Mic size={17}/>}</button><button title="Toggle deafen" onClick={voice.toggleDeafen}>{voice.deafened?<VolumeX size={17}/>:<Headphones size={17}/>}</button></div>
    </aside>

    <section className="social-chat">
      <header className="social-chat-head"><span className="chat-head-icon">{room.kind==='voice'?<AudioLines size={18}/>:<span>#</span>}</span><b>{room.name}</b><i/><span className="head-topic">{room.kind==='voice'?'Voice lounge · connect and play together':'A cozy corner for the squad'}</span><div className="head-tools"><button title="Start voice call"><Phone size={18}/></button><button title="Share screen"><Video size={18}/></button><button title="Inbox"><AtSign size={18}/></button><button title="More"><MoreHorizontal size={19}/></button></div></header>
      {room.kind==='voice' ? <div className="voice-room-stage"><div className="voice-room-intro"><div className="voice-pulse"><AudioLines size={30}/></div><h1>{room.name}</h1><p>{voice.status==='connected'?'Connected to voice room':voice.status==='connecting'?'Connecting…':voice.status==='reconnecting'?'Reconnecting…':'Join the room to talk with your squad.'}</p>{(voice.error||voiceNotice)&&<p className="voice-notice">{voice.error||voiceNotice}</p>}{voice.playbackBlocked&&<button className="join-voice-button" onClick={()=>void voice.enableAudioPlayback()}>Enable audio playback</button>}<button className="join-voice-button" disabled={voice.status==='connecting'||voice.status==='reconnecting'} onClick={toggleVoice}>{voice.status==='disconnected'?'Join voice channel':voice.status==='connecting'?'Connecting…':voice.status==='reconnecting'?'Reconnecting…':'Leave voice'}</button></div><div className="voice-members">{voice.members.map(member=><div className={`voice-member ${member.speaking?'voice-member-speaking':''}`} key={member.identity}><div className="social-avatar tone-violet">{member.name.slice(0,1).toUpperCase()}<i className={member.isLocal?'self-online':''}/></div><b>{member.name}{member.isLocal?' (you)':''}</b><span>{member.muted?'Muted':member.speaking?'Speaking':'Listening'}</span></div>)}</div><div className="voice-control-dock"><div className="voice-control-status"><span className={`connection-dot ${voice.status==='connected'?'':'connection-off'}`}/><div><b>{voice.status==='connected'?'Connected':voice.status==='connecting'?'Connecting':voice.status==='reconnecting'?'Reconnecting':'Not connected'}</b><small>GCC Playroom / {room.name} · {voice.members.length} participant{voice.members.length===1?'':'s'}</small></div><button title="Copy invite" onClick={()=>navigator.clipboard?.writeText(`${location.origin}/social?room=${room.id}`)}><Users size={17}/></button></div><div className="voice-controls"><button className={voice.muted?'control-active':''} title="Mute microphone" onClick={()=>void voice.toggleMute()}>{voice.muted?<MicOff size={18}/>:<Mic size={18}/>}</button><button className={voice.deafened?'control-active':''} title="Deafen" onClick={voice.toggleDeafen}>{voice.deafened?<VolumeX size={18}/>:<Headphones size={18}/>}</button><button title="Screen sharing is not part of this voice prototype" disabled><Video size={18}/></button><button title="Soundboard is not part of this voice prototype" disabled><AudioLines size={18}/></button><button className="leave-call" disabled={voice.status==='disconnected'} onClick={()=>{void voice.leave();playSound('leave')}} title="Leave voice"><Phone size={18}/></button></div></div></div> : <><div className="chat-feed">{channelMessages.length===0&&<div className="channel-welcome"><div className="welcome-hash">#</div><h1>Welcome to #{room.name}!</h1><p>This is the start of the conversation. Say hello to your squad.</p></div>}{channelMessages.map(message=><article key={message.id} className="chat-message"><div className={`social-avatar tone-${message.tone}`}>{message.initials}</div><div className="message-copy"><div className="message-meta"><b>{message.author}</b><span>{message.sentAt}</span></div><p>{message.text}</p>{message.attachment&&<div className="attachment-card"><div className="attachment-preview"><Image size={24}/></div><div><b>{message.attachment.name}</b><span>{message.attachment.detail}</span></div><button title="View attachment"><ArrowDown size={16}/></button></div>}</div></article>)}</div><div className="typing-note">{activeSession ? `Currently playing ${activeSession.game_title}` : 'Local messages are saved on this device'}</div><div className="message-composer"><button className="composer-add" onClick={()=>fileRef.current?.click()} title="Attach file"><Plus size={20}/></button><input ref={fileRef} hidden type="file" accept="image/*,video/*,.mp3,.ogg,.wav" onChange={event=>attachFile(event.target.files?.[0])}/><input value={draft} onChange={event=>setDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();sendMessage()}}} placeholder={`Message #${room.name}`} /><button title="Send gift"><Gift size={18}/></button><button title="Add emoji"><Smile size={18}/></button><button className="send-button" disabled={!draft.trim()} onClick={sendMessage} title="Send"><Send size={17}/></button></div></>}
    </section>

    <aside className="social-members"><div className="members-search"><Search size={15}/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Find a friend"/><button title="Add friend"><Plus size={16}/></button></div><div className="members-heading">YOUR SQUAD <span>{filteredFriends.length}</span></div>{filteredFriends.map(friend=><div className="member-card" key={friend.name}><div className={`social-avatar tone-${friend.tone}`}>{friend.initials}<i className={friend.status==='In game'?'playing-dot':'self-online'}/></div><div><b>{friend.name}</b><span>{friend.status==='In game'?<><Gamepad2 size={12}/>{friend.game}</>:friend.status}</span></div>{friend.status==='In game'&&<button title={`${friend.name} is playing ${friend.game}; game invites require a GCC service`} onClick={()=>setVoiceNotice(`Join Game for ${friend.name} requires a connected GCC service.`)}><Gamepad2 size={16}/></button>}</div>)}<button className="invite-friend" onClick={()=>{void navigator.clipboard?.writeText('Join my GCC Playroom');setVoiceNotice('Invite text copied. A shareable invite link needs a GCC service.')}}><Plus size={15}/> Invite a friend</button><div className="squad-card"><div className="squad-card-icon"><Users size={19}/></div><b>Your next co-op starts here</b><span>Invite friends to a voice room and play together.</span><button onClick={()=>setRoomId('voice-squad')}>Open squad voice</button></div><div className="soundboard-mini"><div><AudioLines size={15}/><b>Soundboard</b></div><button className={soundboardMuted?'sound-muted':''} onClick={()=>setSoundboardMuted(!soundboardMuted)} title={soundboardMuted?'Unmute soundboard':'Mute soundboard'}>{soundboardMuted?<VolumeX size={15}/>:<Volume2 size={15}/>}</button><div className="sound-chips"><button disabled={soundboardMuted} onClick={()=>playSound('gg')}>GG</button><button disabled={soundboardMuted} onClick={()=>playSound('nice')}>Nice!</button><button disabled={soundboardMuted} onClick={()=>playSound('cheer')}>🎉</button></div></div></aside>
  </div>;
};
