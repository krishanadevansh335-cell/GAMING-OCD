import React from 'react';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Compass,
  Cpu,
  Download,
  Headphones,
  Home,
  Layers,
  Library,
  LogIn,
  MessageCircle,
  Minus,
  Monitor,
  Palette,
  PanelRightClose,
  PanelRightOpen,
  Radio,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Square,
  Tv,
  Users,
  Volume2,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  SAMPLE_FRIENDS,
  SAMPLE_GROUP_CHAT,
  type PageId,
  type ThemeMode,
} from '../data/mockData';
import { GccLogo, GlassSurface } from './Glass';

interface DesktopShellProps {
  page: PageId;
  onNavigate: (page: PageId) => void;
  theme: ThemeMode;
  onCycleTheme: () => void;
  onSwitchConsole: () => void;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  socialOpen: boolean;
  onToggleSocial: () => void;
  search: string;
  onSearch: (q: string) => void;
  unreadCount: number;
  groupMessages: typeof SAMPLE_GROUP_CHAT;
  onSendGroup: (text: string) => void;
  onAction: (msg: string) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: PageId; label: string; icon: LucideIcon }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'discover', label: 'Discover', icon: Compass },
  { id: 'social', label: 'Social', icon: Users },
  { id: 'platforms', label: 'Platforms', icon: Layers },
  { id: 'performance', label: 'Performance', icon: Cpu },
  { id: 'streaming', label: 'Streaming', icon: Radio },
  { id: 'audio', label: 'Audio', icon: Headphones },
  { id: 'compatibility', label: 'Compatibility', icon: ShieldCheck },
];

const THEME_LABELS: Record<ThemeMode, string> = {
  wine: 'Wine Red',
  emerald: 'Emerald',
  adaptive: 'Adaptive',
};

export const DesktopShell: React.FC<DesktopShellProps> = ({
  page,
  onNavigate,
  theme,
  onCycleTheme,
  onSwitchConsole,
  sidebarCollapsed,
  onToggleSidebar,
  socialOpen,
  onToggleSocial,
  search,
  onSearch,
  unreadCount,
  groupMessages,
  onSendGroup,
  onAction,
  children,
}) => {
  const [draft, setDraft] = React.useState('');

  const submitChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSendGroup(draft.trim());
    setDraft('');
  };

  return (
    <div className="relative z-10 flex h-full w-full gap-3.5 p-3.5">
      {/* Floating Left Glass Sidebar */}
      <GlassSurface
        panel
        sheen={false}
        className={`hidden shrink-0 flex-col justify-between p-2.5 lg:flex ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[208px]'
        }`}
      >
        <div>
          <div className="mb-3 flex items-center justify-between px-1.5 pt-1">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="lg-focus flex items-center gap-2.5 rounded-xl"
              aria-label="GAMING-OCD Home"
            >
              <GccLogo size={32} />
              {!sidebarCollapsed && (
                <span className="text-left leading-tight">
                  <span className="block text-xs font-bold tracking-wider text-[var(--lg-text)]">GCC</span>
                  <span className="block text-[10px] text-[var(--lg-muted)]">Liquid Glass</span>
                </span>
              )}
            </button>
            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={onToggleSidebar}
                aria-label="Collapse sidebar"
                className="lg-focus flex h-6 w-6 items-center justify-center rounded-lg text-[var(--lg-muted)] hover:bg-white/10 hover:text-[var(--lg-text)]"
              >
                <ChevronLeft size={14} />
              </button>
            )}
          </div>

          {sidebarCollapsed && (
            <button
              type="button"
              onClick={onToggleSidebar}
              aria-label="Expand sidebar"
              className="lg-focus mx-auto mb-2 flex h-7 w-7 items-center justify-center rounded-lg text-[var(--lg-muted)] hover:bg-white/10 hover:text-[var(--lg-text)]"
            >
              <ChevronRight size={14} />
            </button>
          )}

          <nav className="flex flex-col gap-1" aria-label="Primary navigation">
            {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
              const active = page === id || (page === 'game-details' && id === 'library');
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onNavigate(id)}
                  title={label}
                  aria-current={active ? 'page' : undefined}
                  className={`lg-btn lg-focus flex items-center gap-2.5 px-3 py-2 text-xs font-medium ${
                    active
                      ? 'bg-[var(--lg-accent-soft)] text-[var(--lg-text)] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_0_22px_var(--lg-accent-soft)]'
                      : 'text-[var(--lg-muted)] hover:bg-white/[0.06] hover:text-[var(--lg-text)]'
                  } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
                >
                  <Icon size={16} className={active ? 'text-[var(--lg-accent)]' : ''} />
                  {!sidebarCollapsed && <span>{label}</span>}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom: Downloads, Settings, Login, Profile */}
        <div className="flex flex-col gap-1 border-t border-white/10 pt-2.5">
          {[
            { id: 'downloads' as PageId, label: 'Downloads', icon: Download },
            { id: 'settings' as PageId, label: 'Settings', icon: Settings },
            { id: 'login' as PageId, label: 'Account', icon: LogIn },
          ].map(({ id, label, icon: Icon }) => {
            const active = page === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onNavigate(id)}
                title={label}
                className={`lg-btn lg-focus flex items-center gap-2.5 px-3 py-2 text-xs font-medium ${
                  active
                    ? 'bg-[var(--lg-accent-soft)] text-[var(--lg-text)]'
                    : 'text-[var(--lg-muted)] hover:bg-white/[0.06] hover:text-[var(--lg-text)]'
                } ${sidebarCollapsed ? 'justify-center px-0' : ''}`}
              >
                <Icon size={16} className={active ? 'text-[var(--lg-accent)]' : ''} />
                {!sidebarCollapsed && <span>{label}</span>}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className={`lg-focus mt-1.5 flex items-center gap-2.5 rounded-2xl border border-white/10 bg-black/25 p-2 hover:border-white/20 ${
              sidebarCollapsed ? 'justify-center' : ''
            }`}
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--lg-accent-soft)] text-[10px] font-bold text-[var(--lg-accent)]">
              KD
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0 text-left">
                <p className="truncate text-[11px] font-semibold text-[var(--lg-text)]">Pilot-KD</p>
                <p className="truncate text-[10px] text-[var(--lg-muted)]">● Online · Sample</p>
              </div>
            )}
          </button>
        </div>
      </GlassSurface>

      {/* Center Column: Floating Top Bar + Main Content */}
      <div className="flex min-w-0 flex-1 flex-col gap-3.5 overflow-hidden">
        {/* Floating Glass Top Navigation */}
        <GlassSurface sheen={false} className="flex h-14 shrink-0 items-center justify-between gap-3 px-3.5">
          <div className="relative flex min-w-0 flex-1 max-w-md items-center">
            <Search size={14} className="pointer-events-none absolute left-3 text-[var(--lg-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                onSearch(e.target.value);
                if (e.target.value.trim() && page === 'home') onNavigate('library');
              }}
              placeholder="Search games, friends, groups…"
              aria-label="Search games, friends, and groups"
              className="lg-input h-9 w-full pl-9 pr-14 text-xs placeholder:text-[var(--lg-muted)]"
            />
            <kbd className="pointer-events-none absolute right-2.5 hidden rounded-md border border-white/15 bg-black/30 px-1.5 py-0.5 font-mono text-[10px] text-[var(--lg-muted)] sm:inline">
              Ctrl K
            </kbd>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span className="hidden rounded-full border border-white/15 bg-black/25 px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-[var(--lg-accent-2)] 2xl:inline">
              Isolated Prototype · Sample Data
            </span>

            {/* 3-Theme Switcher */}
            <button
              type="button"
              onClick={onCycleTheme}
              title="Cycle Wine Red Glass / Emerald Glass / Adaptive Glass"
              className="lg-btn lg-btn-ghost lg-focus inline-flex h-9 items-center gap-1.5 px-3 text-[11px] font-medium"
            >
              <Palette size={13} className="text-[var(--lg-accent)]" />
              <span>{THEME_LABELS[theme]}</span>
            </button>

            {/* Notifications */}
            <button
              type="button"
              onClick={() => onNavigate('notifications')}
              aria-label="Notifications"
              className="lg-btn lg-btn-ghost lg-focus relative flex h-9 w-9 items-center justify-center"
            >
              <Bell size={14} />
              {unreadCount > 0 && (
                <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[var(--lg-accent)]" />
              )}
            </button>

            {/* Desktop / Console Mode Switch */}
            <div className="hidden h-9 items-center rounded-[var(--lg-radius-btn)] border border-white/15 bg-black/25 p-1 sm:inline-flex">
              <button
                type="button"
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-[var(--lg-accent-soft)] px-2.5 text-[11px] font-medium text-[var(--lg-text)]"
              >
                <Monitor size={12} /> Desktop
              </button>
              <button
                type="button"
                onClick={onSwitchConsole}
                className="inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-medium text-[var(--lg-muted)] hover:text-[var(--lg-text)]"
              >
                <Tv size={12} /> Console
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleSocial}
              aria-label={socialOpen ? 'Hide social panel' : 'Show social panel'}
              className="lg-btn lg-btn-ghost lg-focus hidden h-9 w-9 items-center justify-center xl:flex"
            >
              {socialOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
            </button>

            {/* Simulated Native Window Controls */}
            <div className="ml-1 hidden items-center gap-0.5 border-l border-white/10 pl-2 sm:flex">
              <button type="button" onClick={() => onAction('Minimize (simulated).')} aria-label="Minimize" className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--lg-muted)] hover:bg-white/10 hover:text-white">
                <Minus size={12} />
              </button>
              <button type="button" onClick={() => onAction('Maximize (simulated).')} aria-label="Maximize" className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--lg-muted)] hover:bg-white/10 hover:text-white">
                <Square size={10} />
              </button>
              <button type="button" onClick={() => onAction('Close (simulated).')} aria-label="Close" className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--lg-muted)] hover:bg-red-500/80 hover:text-white">
                <X size={13} />
              </button>
            </div>
          </div>
        </GlassSurface>

        {/* Scrollable Content Viewport */}
        <main className="lg-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden pr-0.5">
          {children}
        </main>
      </div>

      {/* Floating Right Glass Social & Group Chat Panels */}
      {socialOpen && (
        <aside className="hidden w-[268px] shrink-0 flex-col gap-3.5 xl:flex" aria-label="Social panel">
          <GlassSurface panel sheen={false} className="flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--lg-muted)]">Friends</h3>
              <span className="rounded-full bg-[var(--lg-accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--lg-accent-2)] tabular-nums">
                {SAMPLE_FRIENDS.length} active
              </span>
            </div>
            <div className="flex flex-col gap-2">
              {SAMPLE_FRIENDS.map((f) => (
                <div key={f.id} className="flex items-center gap-2.5 rounded-2xl bg-black/20 p-2 transition-colors hover:bg-black/30">
                  <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[var(--lg-accent-soft)] text-[10px] font-bold text-[var(--lg-text)]">
                    {f.initials}
                    <span
                      className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#1b0b10]"
                      style={{
                        backgroundColor:
                          f.status === 'in-game' ? 'var(--lg-accent)' : f.status === 'online' ? '#22c55e' : '#f59e0b',
                      }}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium text-[var(--lg-text)]">{f.name}</p>
                    <p className="truncate text-[10px] text-[var(--lg-muted)]">{f.game}</p>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => onAction('Joined voice room "Raid Prep" (simulated).')}
              className="lg-btn lg-btn-ghost flex items-center justify-center gap-1.5 py-2 text-[11px] font-medium"
            >
              <Volume2 size={13} className="text-[var(--lg-accent)]" /> Join Raid Prep Voice
            </button>
          </GlassSurface>

          {/* Separate Group Chat Panel */}
          <GlassSurface panel sheen={false} className="flex min-h-0 flex-1 flex-col gap-2.5 p-4">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--lg-muted)]">
                <MessageCircle size={12} className="text-[var(--lg-accent)]" /> Group Chat
              </h3>
              <span className="h-2 w-2 rounded-full bg-[var(--lg-accent)]" />
            </div>
            <div className="lg-scroll flex flex-1 flex-col gap-2 overflow-y-auto pr-1">
              {groupMessages.map((m) => (
                <div key={m.id} className="rounded-xl bg-black/25 px-3 py-2 text-[11px]">
                  <div className="flex justify-between text-[10px] text-[var(--lg-muted)]">
                    <span className="font-semibold text-[var(--lg-text)]">{m.author}</span>
                    <span>{m.time}</span>
                  </div>
                  <p className="mt-0.5 text-[var(--lg-text)]/90">{m.text}</p>
                </div>
              ))}
            </div>
            <form onSubmit={submitChat} className="flex gap-1.5 pt-1">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Message squad…"
                className="lg-input min-w-0 flex-1 px-2.5 py-1.5 text-[11px]"
              />
              <button type="submit" aria-label="Send" className="lg-btn lg-btn-accent flex h-8 w-8 shrink-0 items-center justify-center">
                <Send size={12} />
              </button>
            </form>
          </GlassSurface>
        </aside>
      )}
    </div>
  );
};
