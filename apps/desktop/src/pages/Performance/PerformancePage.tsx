import React, { useEffect, useState } from 'react';
import { Shield, Plus, Trash2, Check } from 'lucide-react';
import { tauriBridge } from '../../services/tauriBridge';

export const PerformancePage: React.FC = () => {
  const [profile, setProfile] = useState<'Eco' | 'Balanced' | 'Performance' | 'Turbo'>('Performance');
  const [keepRunning, setKeepRunning] = useState<string[]>([]);
  const [newExe, setNewExe] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    tauriBridge.getGameModeConfig().then((cfg) => {
      setKeepRunning(cfg.keep_running);
    });
  }, []);

  const persistList = async (updated: string[]) => {
    setKeepRunning(updated);
    await tauriBridge.updateGameModeConfig({ keep_running: updated });
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleAddExe = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newExe.trim().toLowerCase();
    if (!cleaned || keepRunning.some((x) => x.toLowerCase() === cleaned)) return;
    setNewExe('');
    await persistList([...keepRunning, cleaned]);
  };

  const handleRemoveExe = async (exe: string) => {
    await persistList(keepRunning.filter((item) => item !== exe));
  };

  return (
    <div className="p-8 space-y-8">
      <div>
        <h2 className="text-2xl font-bold tracking-tight text-white">Performance &amp; Game Mode</h2>
        <p className="text-sm text-neutral-400">
          Configure power profiles and manage persistent processes kept running during Game Mode
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        {(['Eco', 'Balanced', 'Performance', 'Turbo'] as const).map((mode) => (
          <button
            key={mode}
            onClick={() => setProfile(mode)}
            className={`p-5 rounded-xl border text-left transition ${
              profile === mode
                ? 'border-cyan-500 bg-cyan-500/10 text-cyan-200 shadow-[0_0_15px_rgba(6,182,212,0.15)]'
                : 'border-neutral-800 bg-neutral-900/40 text-neutral-400 hover:border-neutral-700'
            }`}
          >
            <div className="font-bold text-lg mb-1">{mode}</div>
            <p className="text-xs text-neutral-400">
              {mode === 'Turbo'
                ? 'Max TDP & GPU Overclock'
                : mode === 'Performance'
                ? 'High clocks & frame pacing'
                : 'Power efficient'}
            </p>
          </button>
        ))}
      </div>

      {/* Persistent keep_running Whitelist Editor */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Shield className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="font-bold text-neutral-100">Always Keep Running (Whitelist)</h3>
              <p className="text-xs text-neutral-400">
                Persisted in <code className="text-cyan-400">%LOCALAPPDATA%\gaming-ocd\config.json</code>. These apps (Discord voice, Steam, etc.) are never suspended.
              </p>
            </div>
          </div>
          {savedNotice && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 bg-emerald-950/60 border border-emerald-800/50 px-2.5 py-1 rounded-lg">
              <Check className="w-3.5 h-3.5" />
              Saved
            </span>
          )}
        </div>

        <form onSubmit={handleAddExe} className="flex gap-2">
          <input
            type="text"
            value={newExe}
            onChange={(e) => setNewExe(e.target.value)}
            placeholder="Add executable name (e.g. obs64.exe)"
            className="flex-1 px-3.5 py-2 rounded-lg bg-neutral-950 border border-neutral-800 text-sm text-neutral-100 placeholder-neutral-500 focus:outline-none focus:border-cyan-500"
          />
          <button
            type="submit"
            className="flex items-center gap-1.5 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 text-neutral-950 text-xs font-bold rounded-lg transition"
          >
            <Plus className="w-4 h-4" />
            Add
          </button>
        </form>

        <div className="flex flex-wrap gap-2 pt-1">
          {keepRunning.map((exe) => (
            <div
              key={exe}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-neutral-950 border border-neutral-800 text-xs text-neutral-200"
            >
              <span>{exe}</span>
              <button
                onClick={() => handleRemoveExe(exe)}
                title={`Remove ${exe}`}
                className="text-neutral-500 hover:text-rose-400 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
