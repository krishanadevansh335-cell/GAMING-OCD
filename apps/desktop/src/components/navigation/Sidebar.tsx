import { AudioLines, Cpu, Gamepad2, House, LayoutDashboard, Library, SlidersHorizontal, MessageCircle, Radio, Settings2, ShieldCheck, X, type LucideIcon } from 'lucide-react';

export interface NavigationItem { id: string; label: string; icon: LucideIcon }
// Provisional sidebar order. Reorder these entries when the UI/UX layout changes.
export const navItems: NavigationItem[] = [
  { id: 'home', label: 'Home', icon: House },
  { id: 'library', label: 'Game Launcher', icon: Library },
  { id: 'profiles', label: 'Game Profiles', icon: SlidersHorizontal },
  { id: 'session', label: 'Gaming Session', icon: LayoutDashboard },
  { id: 'compatibility', label: 'Compatibility', icon: ShieldCheck },
  { id: 'performance', label: 'Performance', icon: Cpu },
  { id: 'streaming', label: 'Streaming', icon: Radio },
  { id: 'audio', label: 'Audio Studio', icon: AudioLines },
  { id: 'communication', label: 'Social', icon: MessageCircle },
  { id: 'settings', label: 'Settings', icon: Settings2 },
];

interface SidebarProps {
  active: string;
  pinned: boolean;
  mobileOpen: boolean;
  onNavigate: (id: string) => void;
  onPin: () => void;
  onClose: () => void;
}

export function Sidebar({ active, pinned, mobileOpen, onNavigate, onPin, onClose }: SidebarProps) {
  return (
    <>
      {mobileOpen && <button aria-label="Close navigation" className="gcc-mobile-scrim" onClick={onClose} />}
      <div className={`gcc-sidebar-space ${pinned ? 'is-pinned' : ''}`}>
        <aside className={`gcc-sidebar ${pinned ? 'is-pinned' : ''} ${mobileOpen ? 'is-mobile-open' : ''}`} aria-label="Primary navigation">
          <div className="gcc-sidebar-brand">
            <button className="gcc-brand-link" onClick={() => onNavigate('home')} aria-label="GAMING-OCD home">
              <span className="gcc-brand-icon"><Gamepad2 size={27} strokeWidth={1.8} /></span>
              <span className="gcc-sidebar-label gcc-brand-text"><strong>GAMING-OCD</strong><small>Gaming Control Center</small></span>
            </button>
            <button className="gcc-pin gcc-sidebar-label" onClick={onPin} title={pinned ? 'Collapse sidebar' : 'Pin sidebar open'} aria-label={pinned ? 'Collapse sidebar' : 'Pin sidebar open'}>
              {pinned ? '‹' : '›'}
            </button>
            <button className="gcc-mobile-close" onClick={onClose} aria-label="Close navigation"><X size={18} /></button>
          </div>
          <nav className="gcc-nav">
            {navItems.map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => onNavigate(id)} title={label} aria-label={label}
                aria-current={active === id ? 'page' : undefined} className={`gcc-nav-item ${active === id ? 'is-active' : ''}`}>
                <Icon size={19} strokeWidth={1.9} className="gcc-nav-icon" />
                <span className="gcc-sidebar-label">{label}</span>
              </button>
            ))}
          </nav>
          <div className="gcc-sidebar-version"><span className="gcc-status-dot" /><span className="gcc-sidebar-label">GAMING-OCD · v0.1</span></div>
        </aside>
      </div>
    </>
  );
}
