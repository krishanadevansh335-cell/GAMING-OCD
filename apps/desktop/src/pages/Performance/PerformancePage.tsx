import React, { useEffect, useState } from 'react';
import { Activity, Gauge, Archive } from 'lucide-react';
import { tauriBridge } from '../../services/tauriBridge';
import { LivePerformance } from './LivePerformance';
import { HardwareSensors } from './HardwareSensors';
import { FramePerformance } from './FramePerformance';
import { SaveManager } from './SaveManager';
import { SystemStats } from '../../types/game';
import './PerformancePage.css';

export const PerformancePage: React.FC = () => {
  const [system, setSystem] = useState<SystemStats | null>(null);
  const [section, setSection] = useState<'telemetry' | 'fps' | 'saves'>('telemetry');

  useEffect(() => {
    tauriBridge.getSystemSummary().then(setSystem).catch(() => {});
  }, []);

  return (
    <div className="gcc-content-page gcc-performance-page">
      <header className="gcc-page-header">
        <h2 className="text-2xl font-bold tracking-tight">Performance</h2>
        <p className="text-sm">Monitor your PC, measure game performance and manage save backups.</p>
      </header>
      <nav className="gcc-poster-tabs" aria-label="Performance sections">
        {([
          { id: 'telemetry', label: 'System usage', Icon: Activity },
          { id: 'fps', label: 'Game FPS', Icon: Gauge },
          { id: 'saves', label: 'Save backups', Icon: Archive },
        ] as const).map(({ id, label, Icon }) => (
          <button key={id} type="button" className={`gcc-poster-tab${section === id ? ' is-active' : ''}`}
            aria-pressed={section === id} onClick={() => setSection(id)}>
            <Icon size={14} /> {label}
          </button>
        ))}
      </nav>
      {section === 'telemetry' && <>
        <LivePerformance />
        <HardwareSensors />
        {system?.bazzite && <section className="gcc-card p-5">
          <h3 className="font-bold">Bazzite environment</h3>
          <p className="text-sm">Bazzite detected · {system.steam_gaming_mode ? 'Steam Gaming Mode environment detected' : 'Desktop environment'}</p>
          <p className="mt-2 text-xs">Steam library discovery and URI handoff use the Linux adapter. Runtime verification on Bazzite is still pending.</p>
        </section>}
      </>}
      {section === 'fps' && <FramePerformance />}
      {section === 'saves' && <SaveManager />}
    </div>
  );
};
