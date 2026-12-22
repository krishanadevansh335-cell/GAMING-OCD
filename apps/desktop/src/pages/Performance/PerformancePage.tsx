import React, { useEffect, useState } from 'react';
import { Shield, Plus, Trash2, Check } from 'lucide-react';
import { tauriBridge } from '../../services/tauriBridge';
import { LivePerformance } from './LivePerformance';
import { FramePerformance } from './FramePerformance';

export const PerformancePage: React.FC = () => {
  const [keepRunning, setKeepRunning] = useState<string[]>([]);
  const [newExe, setNewExe] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  useEffect(() => {
    tauriBridge.getGameModeConfig().then((cfg) => {
      setKeepRunning(cfg.keep_running);
    }).catch((error) => setErrorNotice(String(error)));
  }, []);

  const persistList = async (updated: string[]) => {
    setKeepRunning(updated);
    setErrorNotice(null);
    try {
      await tauriBridge.updateGameModeConfig({ keep_running: updated });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 1800);
    } catch (error) {
      setErrorNotice(String(error));
      setKeepRunning(keepRunning);
    }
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
    <div className="gcc-content-page gcc-performance-page">
      <header className="gcc-page-header">
        <h2 className="text-2xl font-bold tracking-tight text-white">Performance &amp; Game Mode</h2>
        <p className="text-sm text-neutral-400">
          Configure power profiles and manage persistent processes kept running during Game Mode
        </p>
      </header>

      <LivePerformance />
      <FramePerformance />

      {errorNotice && <p className="rounded-lg border border-rose-900/60 bg-rose-950/30 p-3 text-sm text-rose-300" role="alert">{errorNotice}</p>}

      {/* Persistent keep_running Whitelist Editor */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Shield className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="font-bold text-neutral-100">Always Keep Running (Whitelist)</h3>
              <p className="text-xs text-neutral-400">
                Persisted in <code className="text-cyan-400">%LOCALAPPDATA%\gaming-ocd\config.json</code>. Automatic background-process suspension is currently disabled while recovery safety is being hardened.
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
