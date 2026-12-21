import React, { ReactNode, useState } from 'react';
import { Activity, AudioLines, Bell, ChevronDown, CircleHelp, Compass, Gamepad2, Headphones, Home, Library, MessageCircle, Mic, MicOff, Monitor, MoreHorizontal, Search, Settings, ShieldCheck, Volume2, Wifi } from 'lucide-react';
import { useGameStore } from '../../stores/useGameStore';

interface ShellProps { children: ReactNode }

const communities = [
  { icon: Gamepad2, label: 'GAMING-OCD', color: 'bg-indigo-500', active: true },
  { icon: '🎮', label: 'Game library', color: 'bg-emerald-600' },
  { icon: '🪐', label: 'Discover', color: 'bg-rose-500' },
];

export const Shell: React.FC<ShellProps> = ({ children }) => {
  const { activeTab, setActiveTab, games, activeSession } = useGameStore();
  const [friendsOpen, setFriendsOpen] = useState(true);
  const [muted, setMuted] = useState(false);
  const [selectedChannel, setSelectedChannel] = useState('overview');
  const nav = [
    { id: 'home', label: 'Overview', icon: Home }, { id: 'library', label: 'Game library', icon: Library },
    { id: 'compatibility', label: 'Compatibility', icon: ShieldCheck }, { id: 'performance', label: 'Performance', icon: Activity },
    { id: 'social', label: 'Social & voice', icon: MessageCircle }, { id: 'audio', label: 'Audio & voice', icon: AudioLines }, { id: 'routing', label: 'OS switcher', icon: Monitor },
  ];

  return <div className="discord-shell">
    <aside className="server-rail" aria-label="Servers">
      <button className="server-mark" title="GAMING-OCD"><Gamepad2 size={23}/></button>
      <div className="rail-divider" />
      {communities.map((item, i) => <button key={i} title={item.label} className={`server-icon ${item.active ? 'server-selected' : ''} ${item.color}`}>
        {typeof item.icon === 'string' ? <span>{item.icon}</span> : <item.icon size={21}/>}<i />
      </button>)}
      <button className="server-icon add-server" title="Add a server">+</button>
      <div className="rail-bottom"><button className="server-icon rail-help" title="Help"><CircleHelp size={20}/></button></div>
    </aside>

    <aside className="channel-sidebar">
      <button className="workspace-title"><span>GAMING-OCD</span><ChevronDown size={16}/></button>
      <div className="channel-scroll">
        <button className="nav-quick active"><Compass size={17}/> Activity</button>
        <button className="nav-quick"><Bell size={17}/> Notifications <span className="unread-dot"/></button>
        <div className="channel-heading">GAMING CENTER <button aria-label="More channels"><MoreHorizontal size={16}/></button></div>
        {nav.map(item => <button key={item.id} onClick={() => {setActiveTab(item.id); setSelectedChannel(item.id)}} className={`channel-link ${activeTab === item.id ? 'channel-active' : ''}`}><span className="channel-hash"><item.icon size={16}/></span>{item.label}{item.id === 'library' && games.length > 0 && <span className="channel-count">{games.length}</span>}</button>)}
        <div className="channel-heading voice-heading">VOICE LOUNGE <button aria-label="More voice channels"><MoreHorizontal size={16}/></button></div>
        <button onClick={() => setSelectedChannel('voice')} className={`channel-link ${selectedChannel === 'voice' ? 'channel-active' : ''}`}><span className="channel-hash"><Volume2 size={16}/></span>General voice</button>
        <div className="voice-participant"><span className="avatar avatar-cyan">K</span><span>kisu_player</span><span className="voice-live"><Wifi size={13}/></span></div>
      </div>
      <div className="account-card">
        <div className="avatar avatar-purple">K<span className="online-indicator"/></div>
        <div className="account-copy"><b>kisu_player</b><small>Ready to play</small></div>
        <button className={`account-action ${muted ? 'action-on' : ''}`} onClick={() => setMuted(!muted)} title={muted ? 'Unmute microphone' : 'Mute microphone'}>{muted ? <MicOff size={17}/> : <Mic size={17}/>}</button>
        <button className="account-action" title="User settings" onClick={() => setActiveTab('settings')}><Settings size={17}/></button>
      </div>
    </aside>

    <main className="main-pane">
      <header className="topbar"><div className="breadcrumbs"><Gamepad2 size={17}/><span className="crumb-slash">/</span><span>{nav.find(n => n.id === activeTab)?.label ?? 'Overview'}</span></div><div className="topbar-actions"><button className="top-icon" title="Notifications"><Bell size={18}/></button><button className="top-icon" title="Help"><CircleHelp size={18}/></button><div className="top-divider"/><button className="search-button"><Search size={15}/><span>Search games and channels</span><kbd>Ctrl K</kbd></button></div></header>
      <div className="content-row"><section className="page-content">{children}</section>
        {friendsOpen && <aside className="friends-panel"><div className="friends-heading"><div><h2>Friends</h2><p>Your gaming circle</p></div><button className="top-icon" onClick={() => setFriendsOpen(false)} title="Close friends panel"><MoreHorizontal size={19}/></button></div>
          <div className="friends-section-title">PLAYING NOW <span>2</span></div>
          <div className="friend-card"><div className="avatar avatar-orange">M<i className="status-dot playing"/></div><div className="friend-info"><b>mika.exe</b><span><Gamepad2 size={12}/> Playing Stardew Valley</span><small>In voice · Cozy games</small></div><button className="friend-more" title="More options"><MoreHorizontal size={17}/></button></div>
          <div className="friend-card"><div className="avatar avatar-green">J<i className="status-dot playing"/></div><div className="friend-info"><b>jules</b><span><Gamepad2 size={12}/> Playing Hades II</span><small>In voice · After hours</small></div><button className="friend-more" title="More options"><MoreHorizontal size={17}/></button></div>
          <div className="friends-section-title friends-online">ONLINE <span>3</span></div>
          <div className="friend-card compact"><div className="avatar avatar-blue">A<i className="status-dot online"/></div><div className="friend-info"><b>arcade_ash</b><small>Online</small></div></div>
          <div className="friend-card compact"><div className="avatar avatar-pink">R<i className="status-dot online"/></div><div className="friend-info"><b>riven</b><small>Online</small></div></div>
          <div className="friend-card compact"><div className="avatar avatar-yellow">T<i className="status-dot online"/></div><div className="friend-info"><b>tinywizard</b><small>Online</small></div></div>
          <div className="friends-callout"><Headphones size={18}/><div><b>Find your party</b><span>Jump into a voice channel and play together.</span></div></div>
        </aside>}
      </div>
      <footer className="status-bar"><span className="status-ready"><i/>{activeSession ? `Playing ${activeSession.game_title}` : 'All systems operational'}</span><span>GAMING-OCD <span className="version">v0.1</span></span></footer>
    </main>
  </div>;
};
