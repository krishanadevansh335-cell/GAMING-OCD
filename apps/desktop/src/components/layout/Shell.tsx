import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Gamepad2, Menu, MessageCircle, Search, Settings2, Users, X } from 'lucide-react';
import { Sidebar, navItems } from '../navigation/Sidebar';
import { useGameStore } from '../../stores/useGameStore';
import { useRoomStore } from '../../stores/useRoomStore';
import { useRecordingStore } from '../../stores/useRecordingStore';
import { useCommunicationStore } from '../../stores/useCommunicationStore';
import { useLocalProfileStore } from '../../stores/useLocalProfileStore';
import { communicationService } from '../../services/communicationService';
import { AppDialog } from '../dialogs/AppDialog';
import { APP_NAME, APP_SHORT_NAME } from '../../branding';

type SidebarFriend = { id: string; state: string; display_name: string; username: string; online?: boolean };
type SidebarCommunity = { id: string; name: string; description?: string };
type SidebarNotifications = { items: { payload: Record<string, unknown> }[] };

export function Shell({ children, onConnectAccount, onEnterConsole }: { children: ReactNode; onConnectAccount?: () => void; onEnterConsole?: () => void }) {
  const { activeTab, setActiveTab } = useGameStore();
  const games = useGameStore(s => s.games);
  const setSelectedGame = useGameStore(s => s.setSelectedGame);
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
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [socialOpen, setSocialOpen] = useState<'friends' | 'groups' | null>(null);
  const [friends, setFriends] = useState<SidebarFriend[]>([]);
  const [communities, setCommunities] = useState<SidebarCommunity[]>([]);
  const [unreadByCommunity, setUnreadByCommunity] = useState<Record<string, number>>({});
  const [socialError, setSocialError] = useState('');
  const searchBox = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const socialRailRef = useRef<HTMLDivElement>(null);
  const matches = navItems.filter(item => item.label.toLowerCase().includes(search.trim().toLowerCase()));
  const gameMatches = search.trim() ? games.filter(game => game.title.toLowerCase().includes(search.trim().toLowerCase())).slice(0, 6) : [];
  function openGame(game: typeof games[number]) {
    setSelectedGame(game);
    navigate('profiles');
  }
  const current = navItems.find(item => item.id === (activeTab === 'session' ? 'performance' : activeTab === 'compatibility' || activeTab === 'profiles' ? 'library' : ['devices', 'display', 'lighting'].includes(activeTab) ? 'hardware' : activeTab));

  function navigate(id: string) {
    setActiveTab(id);
    setMobileOpen(false);
    setSearch('');
    setSearchOpen(false);
  }

  useEffect(() => {
    function close(event: MouseEvent) {
      if (!searchBox.current?.contains(event.target as Node)) setSearchOpen(false);
      if (!socialRailRef.current?.contains(event.target as Node)) setSocialOpen(null);
    }
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  useEffect(() => {
    if (!profile || communicationStatus !== 'connected') {
      setFriends([]); setCommunities([]); setUnreadByCommunity({}); setSocialError('');
      return;
    }
    let active = true;
    void Promise.all([
      communicationService.api<SidebarFriend[]>('GET', '/v1/friends'),
      communicationService.api<SidebarCommunity[]>('GET', '/v1/communities'),
      communicationService.api<SidebarNotifications>('GET', '/v1/notifications?unread=true'),
    ]).then(([friendRows, groupRows, notifications]) => {
      if (!active) return;
      setFriends(friendRows.filter(f => f.state === 'accepted'));
      setCommunities(groupRows);
      const counts: Record<string, number> = {};
      for (const n of notifications.items ?? []) {
        const id = n.payload.community_id;
        if (typeof id === 'string') counts[id] = (counts[id] ?? 0) + 1;
      }
      setUnreadByCommunity(counts);
      setSocialError('');
    }).catch(err => { if (active) setSocialError(String(err)); });
    return () => { active = false; };
  }, [profile, communicationStatus]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInput.current?.focus();
        setSearchOpen(true);
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);

  const totalUnread = Object.values(unreadByCommunity).reduce((sum, n) => sum + n, 0);
  const onlineCount = friends.filter(f => f.online).length;

  const socialRailControl = (
    <div className="gcc-sidebar-social" ref={socialRailRef}>
      <button
        type="button"
        className={`gcc-nav-item gcc-sidebar-social-btn${socialOpen === 'friends' ? ' is-active' : ''}`}
        onClick={() => setSocialOpen(cur => cur === 'friends' ? null : 'friends')}
        aria-label="Friends"
        aria-expanded={socialOpen === 'friends'}
        title="Friends"
      >
        <span className="gcc-dock-icon relative">
          <Users size={18} className="gcc-nav-icon" />
          {onlineCount > 0 && <i className="gcc-rail-dot is-online" aria-hidden="true" />}
        </span>
        <span className="gcc-sidebar-label">Friends</span>
        {friends.length > 0 && <span className="gcc-rail-badge gcc-sidebar-label">{friends.length}</span>}
      </button>

      <button
        type="button"
        className={`gcc-nav-item gcc-sidebar-social-btn${socialOpen === 'groups' ? ' is-active' : ''}`}
        onClick={() => setSocialOpen(cur => cur === 'groups' ? null : 'groups')}
        aria-label="Groups"
        aria-expanded={socialOpen === 'groups'}
        title="Groups"
      >
        <span className="gcc-dock-icon relative">
          <MessageCircle size={18} className="gcc-nav-icon" />
          {totalUnread > 0 && <i className="gcc-rail-dot is-unread" aria-hidden="true" />}
        </span>
        <span className="gcc-sidebar-label">Groups</span>
        {totalUnread > 0 && <span className="gcc-rail-badge is-unread gcc-sidebar-label">{totalUnread}</span>}
      </button>

      {socialOpen && (
        <div className="gcc-social-popover" role="dialog" aria-label={socialOpen === 'friends' ? 'Friends' : 'Groups'}>
          <div className="gcc-social-popover-head">
            <strong>{socialOpen === 'friends' ? 'Friends' : 'Groups'}</strong>
            <button type="button" onClick={() => { setSocialOpen(null); navigate('communication'); }}>Open Social →</button>
          </div>
          {!profile ? (
            <div className="gcc-social-popover-empty">
              <p>Connect your account to view {socialOpen}.</p>
              {onConnectAccount && (
                <button type="button" className="gcc-btn gcc-btn-primary py-1.5 text-xs" onClick={() => { setSocialOpen(null); onConnectAccount(); }}>
                  Connect account
                </button>
              )}
            </div>
          ) : communicationStatus !== 'connected' ? (
            <p className="gcc-social-popover-empty">Social is {communicationStatus}.</p>
          ) : socialError ? (
            <p className="gcc-social-popover-empty">Could not load {socialOpen}.</p>
          ) : socialOpen === 'friends' ? (
            friends.length ? (
              <div className="gcc-social-popover-list">
                {friends.slice(0, 8).map(friend => {
                  const name = friend.display_name || friend.username;
                  return (
                    <button key={friend.id} type="button" className="gcc-social-popover-item" onClick={() => { setSocialOpen(null); navigate('communication'); }}>
                      <span className="gcc-social-popover-avatar">{name.slice(0, 1).toUpperCase()}</span>
                      <span className="min-w-0 flex-1 text-left">
                        <strong className="block truncate text-xs text-white">{name}</strong>
                        <small className="text-[10px] text-[#cbb4a6]">{friend.online === undefined ? 'Friend' : friend.online ? 'Online' : 'Offline'}</small>
                      </span>
                      <i className={`gcc-popover-status${friend.online ? ' is-online' : ''}`} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            ) : <p className="gcc-social-popover-empty">No accepted friends yet.</p>
          ) : (
            communities.length ? (
              <div className="gcc-social-popover-list">
                {communities.slice(0, 6).map(community => (
                  <button key={community.id} type="button" className="gcc-social-popover-item" onClick={() => { setSocialOpen(null); navigate('communication'); }}>
                    <span className="gcc-social-popover-avatar is-group"><MessageCircle size={13} /></span>
                    <span className="min-w-0 flex-1 text-left">
                      <strong className="block truncate text-xs text-white">{community.name}</strong>
                      <small className="text-[10px] text-[#cbb4a6]">{(unreadByCommunity[community.id] ?? 0) > 0 ? `${unreadByCommunity[community.id]} unread` : 'Community'}</small>
                    </span>
                    {(unreadByCommunity[community.id] ?? 0) > 0 && <span className="gcc-rail-badge is-unread">{unreadByCommunity[community.id]}</span>}
                  </button>
                ))}
              </div>
            ) : <p className="gcc-social-popover-empty">No communities yet.</p>
          )}
        </div>
      )}
    </div>
  );

  const accountControl = profile ? <div className="gcc-account-control">
    <button className="gcc-sidebar-account" onClick={() => { setDisplayName(profile.display_name); setAccountOpen(value => !value); }} aria-expanded={accountOpen}>
      <span className="gcc-account-avatar">{profile.display_name.slice(0, 1).toUpperCase()}</span>
      <span className="gcc-sidebar-label"><strong>{profile.display_name}</strong><small>{communicationStatus}</small></span>
    </button>
    {accountOpen && <form className="gcc-account-popover" onSubmit={event => { event.preventDefault(); void updateProfile(displayName).then(() => setAccountOpen(false)).catch(() => {}); }}>
      <strong>Account profile</strong><small>@{profile.username} · {communicationStatus}</small>
      <label>Display name<input value={displayName} maxLength={32} onChange={event => setDisplayName(event.target.value)} /></label>
      {profileError && <small role="alert" className="gcc-account-error">{profileError}</small>}
      <div><button type="button" onClick={() => { void logout(); setAccountOpen(false); }}>Sign out</button><button className="gcc-primary-button" disabled={accountLoading}>Save profile</button></div>
    </form>}
  </div> : <button className="gcc-sidebar-account" onClick={() => navigate('settings')} title="Local profile settings">
    <span className="gcc-account-avatar">{(localUsername || APP_SHORT_NAME).slice(0, 1).toUpperCase()}</span>
    <span className="gcc-sidebar-label"><strong>{localUsername || 'Local player'}</strong><small>Local profile</small></span>
  </button>;

  return (
    <div className="gcc-app">
      <Sidebar active={activeTab} mobileOpen={mobileOpen} onNavigate={navigate} onClose={() => setMobileOpen(false)} social={socialRailControl} account={<>{accountControl}{!profile && onConnectAccount && <button className="gcc-connect-link gcc-sidebar-label" onClick={onConnectAccount}>Connect online account</button>}</>} />
      <div className="gcc-workspace">
        <header className="gcc-topbar">
          <div className="gcc-topbar-left">
            <div className="gcc-topbar-title">
              <button className="gcc-menu-button" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={19} /></button>
              <span>{current?.label ?? APP_NAME}</span>
            </div>
            <div className="gcc-search" ref={searchBox}>
              <Search size={16} />
              <input ref={searchInput} placeholder="Search games and pages..." aria-label="Search games and pages" value={search}
                onFocus={() => setSearchOpen(true)} onChange={e => { setSearch(e.target.value); setSearchOpen(true); }}
                onKeyDown={e => {
                  if (e.key === 'Escape') setSearchOpen(false);
                  if (e.key === 'Enter') { if (gameMatches[0]) openGame(gameMatches[0]); else if (matches[0]) navigate(matches[0].id); }
                }} />
              {search ? <button aria-label="Clear search" onClick={() => { setSearch(''); searchInput.current?.focus(); }}><X size={14} /></button> : <kbd className="gcc-search-shortcut">Ctrl K</kbd>}
              {searchOpen && search.trim() && <div className="gcc-search-results">
                {gameMatches.map(game => <button key={game.id} onClick={() => openGame(game)}><Gamepad2 size={16} />{game.title}</button>)}
                {matches.map(({ id, label, icon: Icon }) => (
                  <button key={id} onClick={() => navigate(id)}><Icon size={16} />{label}</button>
                ))}
                {!matches.length && !gameMatches.length && <p>No matching games or pages</p>}
              </div>}
            </div>
          </div>
          <div className="gcc-topbar-actions">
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
          <span><i className="gcc-status-dot" /> {APP_NAME} <b>·</b> Forest Crimson</span>
          <span className="gcc-footer-status">{recording ? 'Recording' : connected ? 'Voice room connected · Experimental' : communicationStatus === 'connected' ? 'Communication connected' : 'Control Center'}</span>
          <button className="gcc-footer-about" onClick={() => setAboutOpen(true)}>About {APP_SHORT_NAME}</button>
        </footer>
      </div>
      {aboutOpen && <AppDialog title={`About ${APP_NAME}`} onCancel={() => setAboutOpen(false)}>
        <p>{APP_NAME} brings your local game library, performance tools and audio controls together.</p>
        <div className="gcc-dialog-actions"><button className="gcc-btn" onClick={() => setAboutOpen(false)}>Close</button></div>
      </AppDialog>}
    </div>
  );
}
