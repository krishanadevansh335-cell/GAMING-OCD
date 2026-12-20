import React from 'react';
import { useGameStore } from '../../stores/useGameStore';

export const CompatibilityPage: React.FC = () => {
  const { games } = useGameStore();

  return (
    <div className="gcc-content-page gcc-compatibility-page">
      <header className="gcc-page-header">
        <h2 className="text-2xl font-bold tracking-tight text-white">Cross-OS Compatibility Matrix</h2>
        <p className="text-sm text-neutral-400">Compatibility data will appear when a verified source is available.</p>
      </header>

      <div className="space-y-3">
        {games.map((game) => (
          <div key={game.id} className="p-4 rounded-xl border border-neutral-800 bg-neutral-900/40 flex items-center justify-between">
            <div>
              <h4 className="font-semibold text-neutral-200">{game.title}</h4>
              <p className="text-xs text-neutral-400">No verified compatibility record is available for this game.</p>
            </div>
            <div className="flex flex-col items-end gap-1 text-xs">
              <span className="rounded-full border border-neutral-700 bg-neutral-900 px-3 py-1 text-neutral-300">Unknown</span>
              <span className="text-neutral-500">Source: none</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
