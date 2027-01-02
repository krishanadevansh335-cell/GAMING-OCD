import { useState } from 'react';
import { Gamepad2, Lightbulb, Monitor } from 'lucide-react';
import { DevicesPage } from '../Devices/DevicesPage';
import { DisplayPage } from '../Display/DisplayPage';
import { LightingPage } from '../Lighting/LightingPage';

export type HardwareSection = 'devices' | 'display' | 'lighting';

export function HardwarePage({ initialSection = 'devices' }: { initialSection?: HardwareSection }) {
  const [section, setSection] = useState<HardwareSection>(initialSection);
  return <div className="gcc-content-page space-y-5">
    <header className="gcc-page-header">
      <h2>Hardware</h2>
      <p>Manage peripherals, displays and device lighting.</p>
    </header>
    <nav className="gcc-poster-tabs" aria-label="Hardware sections">
      {([
        { id: 'devices', label: 'Devices', Icon: Gamepad2 },
        { id: 'display', label: 'Display', Icon: Monitor },
        { id: 'lighting', label: 'Lighting', Icon: Lightbulb },
      ] as const).map(({ id, label, Icon }) => <button key={id} type="button"
        className={`gcc-poster-tab${section === id ? ' is-active' : ''}`}
        aria-pressed={section === id} onClick={() => setSection(id)}><Icon size={14} /> {label}</button>)}
    </nav>
    {section === 'devices' && <DevicesPage embedded />}
    {section === 'display' && <DisplayPage embedded />}
    {section === 'lighting' && <LightingPage embedded />}
  </div>;
}
