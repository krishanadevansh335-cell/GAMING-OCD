import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Gamepad2, Menu, Search, Settings2, X } from 'lucide-react';
import { Sidebar, navItems } from '../navigation/Sidebar';
import { useGameStore } from '../../stores/useGameStore';
import { useRoomStore } from '../../stores/useRoomStore';
import { useRecordingStore } from '../../stores/useRecordingStore';
import { useCommunicationStore } from '../../stores/useCommunicationStore';
import { useLocalProfileStore } from '../../stores/useLocalProfileStore';

export function Shell({ children, onConnectAccount, onEnterConsole }: { children: ReactNode; onConnectAccount?: () => void; onEnterConsole?: () => void }) {
  const { activeTab, setActiveTab } = useGameStore();
  const connected = useRoomStore(s => s.connected);
  const recording = useRecordingStore(s => s.recording);
  const profile = useCommunicationStore(s => s.profile);
  const localUsername = useLocalProfileStore(s => s.username);
  const communicationStatus = useCommunicationStore(s => s.status);
  const logout = useCommunicationStore(s => s.logout);
  const updateProfile = useCommunicationStore(s => s.updateProfile);
  const profileError = useCommunicationStore(s => s.error);
  const storageWarning = useCommunicationStore(s => s.storageWarning);
  const accountLoading = useCommunicationStore(s => s.loading);
  const [pinned, setPinned] = useState(() => {
    try { return localStorage.getItem('gcc.sidebar.pinned') !== 'false'; } catch { return true; }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const searchBox = useRef<HTMLDivElement>(null);
  const matches = navItems.filter(item => item.label.toLowerCase().includes(search.trim().toLowerCase()));
  const current = navItems.find(item => item.id === activeTab);

  function navigate(id: string) {
    setActiveTab(id);
    setMobileOpen(false);
    setSearch('');
    setSearchOpen(false);
  }

  useEffect(() => {
    function close(event: MouseEvent) {
      if (!searchBox.current?.contains(event.target as Node)) setSearchOpen(false);
    }
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  function togglePin() {
    setPinned(value => {
      try { localStorage.setItem('gcc.sidebar.pinned', String(!value)); } catch { /* Storage unavailable. */ }
      return !value;
    });
  }

  return (
    <div className="gcc-app">
      <Sidebar active={activeTab} pinned={pinned} mobileOpen={mobileOpen} onNavigate={navigate} onPin={togglePin} onClose={() => setMobileOpen(false)} />
      <div className="gcc-workspace">
        <header className="gcc-topbar">
          <div className="gcc-topbar-title">
            <button className="gcc-menu-button" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={19} /></button>
            <span>{current?.label ?? 'GAMING-OCD'}</span>
          </div>
          <div className="gcc-search" ref={searchBox}>
            <Search size={16} />
            <input placeholder="Search control center..." aria-label="Search pages" value={search}
              onFocus={() => setSearchOpen(true)} onChange={e => { setSearch(e.target.value); setSearchOpen(true); }}
              onKeyDown={e => {
                if (e.key === 'Escape') setSearchOpen(false);
                if (e.key === 'Enter' && matches[0]) navigate(matches[0].id);
              }} />
            {search && <button aria-label="Clear search" onClick={() => setSearch('')}><X size={14} /></button>}
            {searchOpen && search.trim() && <div className="gcc-search-results">
              {matches.length ? matches.map(({ id, label, icon: Icon }) => (
                <button key={id} onClick={() => navigate(id)}><Icon size={16} />{label}</button>
              )) : <p>No matching pages</p>}
            </div>}
          </div>
          <div className="gcc-topbar-actions">{!profile && <button className="gcc-account-chip" onClick={() => navigate('settings')} title="Local-only profile">{localUsername || 'Set local username'} · Local</button>}{!profile && onConnectAccount && <button className="gcc-account-chip" onClick={onConnectAccount}>Online sync</button>}{profile && <div className="gcc-account-control">
            <button className="gcc-account-chip" onClick={() => { setDisplayName(profile.display_name); setAccountOpen(value => !value); }} title={`Communication ${communicationStatus}`}>
              <span className={`gcc-status-dot ${communicationStatus === 'connected' ? '' : 'gcc-status-idle'}`} />{profile.display_name}
            </button>
            {accountOpen && <form className="gcc-account-popover" onSubmit={event => { event.preventDefault(); void updateProfile(displayName).then(() => setAccountOpen(false)).catch(() => {}); }}>
              <strong>Account profile</strong><small>@{profile.username} · {communicationStatus}</small>
              <label>Display name<input value={displayName} maxLength={32} onChange={event => setDisplayName(event.target.value)} /></label>
              {profileError && <small role="alert" className="gcc-account-error">{profileError}</small>}
              <div><button type="button" onClick={() => void logout()}>Sign out</button><button className="gcc-primary-button" disabled={accountLoading}>Save profile</button></div>
            </form>}
          </div>}
          {onEnterConsole && <button className="gcc-top-action" onClick={onEnterConsole} aria-label="Enter Console Mode" title="Console Mode"><Gamepad2 size={18} /></button>}
          <button className="gcc-top-action" onClick={() => navigate('settings')} aria-label="Open settings"><Settings2 size={18} /></button>
          </div>
        </header>
        <main className="gcc-main gcc-scroll">
          <div className="gcc-page">
            {profile && storageWarning && <div className="gcc-communication-warning" role="status">{storageWarning}</div>}
            {children}
          </div>
        </main>
        <footer className="gcc-footer">
          <span><i className="gcc-status-dot" /> GAMING-OCD <b>·</b> Forest Crimson</span>
          <span className="gcc-footer-status">{recording ? 'Recording' : connected ? 'Voice room connected · Experimental' : communicationStatus === 'connected' ? 'Communication connected' : 'Control Center'}</span>
        </footer>
      </div>
    </div>
  );
}
