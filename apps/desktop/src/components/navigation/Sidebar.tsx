import type { KeyboardEvent, ReactNode } from 'react';
import { AudioLines, Clapperboard, Cpu, Gamepad2, House, LayoutDashboard, Library, Lightbulb, MessageCircle, Monitor, Radio, Settings2, SlidersHorizontal, X, type LucideIcon } from 'lucide-react';
import { ShineBorder } from '../motion/GccMotion';
import { APP_NAME } from '../../branding';

export interface NavigationItem { id: string; label: string; icon: LucideIcon }
// Provisional sidebar order. Reorder these entries when the UI/UX layout changes.
export const navItems: NavigationItem[] = [
  { id: 'home', label: 'Base', icon: House },
  { id: 'library', label: 'Vault', icon: Library },
  { id: 'profiles', label: 'Game Center', icon: LayoutDashboard },
  { id: 'performance', label: 'Boost', icon: Cpu },
  { id: 'streaming', label: 'Broadcast', icon: Radio },
  { id: 'replay', label: 'Replay', icon: Clapperboard },
  { id: 'display', label: 'Display', icon: Monitor },
  { id: 'devices', label: 'Devices', icon: Gamepad2 },
  { id: 'lighting', label: 'Lighting', icon: Lightbulb },
  { id: 'deck', label: 'ONYX Deck', icon: SlidersHorizontal },
  { id: 'audio', label: 'Comms', icon: AudioLines },
  { id: 'communication', label: 'Squad', icon: MessageCircle },
  { id: 'settings', label: 'Rig', icon: Settings2 },
];

interface SidebarProps {
  active: string;
  mobileOpen: boolean;
  onNavigate: (id: string) => void;
  onClose: () => void;
  social?: ReactNode;
  account: ReactNode;
}

export function Sidebar({ active, mobileOpen, onNavigate, onClose, social, account }: SidebarProps) {
  function moveDockFocus(event: KeyboardEvent<HTMLElement>) {
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'));
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0 || !buttons.length) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next].focus();
  }
  return (
    <>
      {mobileOpen && <button aria-label="Close navigation" className="gcc-mobile-scrim" onClick={onClose} />}
      <div className="gcc-sidebar-space">
        <aside className={`gcc-sidebar ${mobileOpen ? 'is-mobile-open' : ''}`} aria-label="Primary navigation">
          <div className="gcc-sidebar-brand">
            <button className="gcc-brand-link" onClick={() => onNavigate('home')} aria-label={`${APP_NAME} home`}>
              <span className="gcc-brand-icon"><Gamepad2 size={27} strokeWidth={1.8} /></span>
              <span className="gcc-sidebar-label gcc-brand-text"><strong>ONYX</strong><small>LUNCHER</small></span>
            </button>
            <button className="gcc-mobile-close" onClick={onClose} aria-label="Close navigation"><X size={18} /></button>
          </div>
          <nav className="gcc-nav gcc-nav-main gcc-glass-dock" aria-label="Main navigation" onKeyDown={moveDockFocus}>
            {navItems.filter(item => item.id !== 'settings').map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => onNavigate(id)} title={label} aria-label={label}
                aria-current={active === id || (id === 'profiles' && active === 'session') || (id === 'library' && active === 'compatibility') ? 'page' : undefined} className={`gcc-nav-item ${active === id || (id === 'profiles' && active === 'session') || (id === 'library' && active === 'compatibility') ? 'is-active' : ''}`}>
                <span className="gcc-dock-icon"><Icon size={19} strokeWidth={1.9} className="gcc-nav-icon" /></span>
                {(active === id || (id === 'profiles' && active === 'session') || (id === 'library' && active === 'compatibility')) && <ShineBorder />}
                <span className="gcc-sidebar-label">{label}</span>
              </button>
            ))}
          </nav>
          <div className="gcc-sidebar-bottom">
            <button className={`gcc-nav-item ${active === 'settings' ? 'is-active' : ''}`} onClick={() => onNavigate('settings')} aria-label="Rig (Settings)" title="Rig">
              <Settings2 size={19} className="gcc-nav-icon" /><span className="gcc-sidebar-label">Rig</span>
            </button>
            {social}
            {account}
          </div>
        </aside>
      </div>
    </>
  );
}
