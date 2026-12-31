import { useEffect, useRef } from 'react';
import { useGameStore } from '../../stores/useGameStore';
import { GameProfilesPage } from '../Profiles/GameProfilesPage';
import { GamingSessionPage } from '../Session/GamingSessionPage';

export function GameCenterPage() {
  const tab = useGameStore(s => s.activeTab);
  const liveSection = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (tab === 'session') liveSection.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [tab]);
  return (
    <div className="gcc-content-page gcc-game-center">
      <header className="gcc-page-header">
        <h2>Game Center</h2>
        <p>Manage game preferences, history and live session controls in one place.</p>
      </header>
      <GameProfilesPage embedded />
      <div ref={liveSection} className="space-y-4 scroll-mt-4">
        <h3 className="text-lg font-semibold text-white">Live controls</h3>
        <GamingSessionPage embedded />
      </div>
    </div>
  );
}
