import React, { useEffect, useState } from 'react';
import { Activity, Gauge, Save, Archive, Shield, Plus, Trash2, Check, Sliders } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { tauriBridge } from '../../services/tauriBridge';
import { LivePerformance } from './LivePerformance';
import { HardwareSensors } from './HardwareSensors';
import { GameModePresets } from './GameModePresets';
import { FramePerformance } from './FramePerformance';
import { HudControls } from './PerformanceHud';
import { SaveManager } from './SaveManager';
import { SystemStats } from '../../types/game';
import './PerformancePage.css';

export const PerformancePage: React.FC = () => {
  const [keepRunning, setKeepRunning] = useState<string[]>([]);
  const [defaults, setDefaults] = useState<string[]>([]);
  const [newExe, setNewExe] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [system, setSystem] = useState<SystemStats | null>(null);
  const [section, setSection] = useState<'telemetry' | 'fps' | 'gamemode' | 'hud' | 'saves'>('telemetry');

  useEffect(() => {
    if (isTauri()) {
      invoke<string[]>('get_default_keep_running').then(setDefaults).catch(error => setErrorNotice(String(error)));
    }
    tauriBridge.getSystemSummary().then(setSystem).catch(() => {});
    tauriBridge.getGameModeConfig().then((cfg) => {
      setKeepRunning(cfg.keep_running);
    }).catch((error) => setErrorNotice(String(error)));
  }, []);

  const persistList = async (updated: string[]) => {
    updated = [...defaults, ...updated.filter(item => !defaults.some(base => base.toLowerCase() === item.toLowerCase()))];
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
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Performance</h2>
            <p className="text-sm">
              Live system monitoring, frame capture and performance controls.
            </p>
          </div>
        </div>
      </header>

      <nav className="gcc-poster-tabs" aria-label="Performance sections">
        {[
          { id: 'telemetry', label: 'Live Telemetry', Icon: Activity },
          { id: 'fps', label: 'FPS & Benchmarks', Icon: Gauge },
          { id: 'gamemode', label: 'Game Mode', Icon: Sliders },
          { id: 'hud', label: 'HUD', Icon: Save },
          { id: 'saves', label: 'Save protection', Icon: Archive },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            className={`gcc-poster-tab${section === id ? ' is-active' : ''}`}
            aria-pressed={section === id}
            onClick={() => setSection(id as typeof section)}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </nav>

      {section === 'telemetry' && (
        <>
          <LivePerformance />
          <HardwareSensors />
          {system?.bazzite && <section className="gcc-card p-5">
            <h3 className="font-bold">Bazzite environment</h3>
            <p className="text-sm">Bazzite detected · {system.steam_gaming_mode ? 'Steam Gaming Mode environment detected' : 'Desktop environment'}</p>
            <p className="mt-2 text-xs">Steam library discovery and URI handoff use the Linux adapter. Runtime verification on Bazzite is still pending.</p>
          </section>}
        </>
      )}

      {section === 'fps' && <FramePerformance />}

      {section === 'hud' && <HudControls />}
      {section === 'saves' && <SaveManager />}

      {section === 'gamemode' && (
        <div className="space-y-5">
          <GameModePresets />
          {errorNotice && <p className="rounded-lg border border-rose-900/60 bg-rose-950/30 p-3 text-sm text-rose-300" role="alert">{errorNotice}</p>}

          {/* Persistent keep_running Whitelist Editor */}
          <section className="gcc-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-emerald-800/50 bg-emerald-950/40 text-emerald-400">
              <Shield className="h-5 w-5" />
            </span>
            <div>
              <h3 className="text-base font-bold text-neutral-100">Always Keep Running (Whitelist)</h3>
              <p className="text-xs text-neutral-400">
                Persisted in <code>%LOCALAPPDATA%\gaming-ocd\config.json</code>. Automatic background-process suspension stays disabled for safety.
              </p>
            </div>
          </div>
          {savedNotice && (
            <span className="gcc-pill gcc-pill-emerald">
              <Check className="h-3.5 w-3.5" /> Saved
            </span>
          )}
        </div>

        <div className="gcc-card-subtle space-y-2">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-300">Built-in protected apps</h4>
          <p className="text-xs text-neutral-500">Included by default for voice, Steam, and overlays.</p>
          <div className="flex flex-wrap gap-2">
            {defaults.map(exe => <span key={exe} className="gcc-pill gcc-pill-emerald">{exe}</span>)}
          </div>
        </div>

        <div className="space-y-2.5">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-300">Custom apps</h4>
          <form onSubmit={handleAddExe} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newExe}
              onChange={(e) => setNewExe(e.target.value)}
              placeholder="Add executable name (e.g. obs64.exe)"
              className="gcc-control min-w-[220px] flex-1"
            />
            <button type="submit" className="gcc-btn gcc-btn-primary">
              <Plus className="h-4 w-4" /> Add
            </button>
          </form>

          <div className="flex flex-wrap gap-2 pt-1">
            {keepRunning.filter(exe => !defaults.some(base => base.toLowerCase() === exe.toLowerCase())).map((exe) => (
              <div key={exe} className="gcc-pill gap-2 py-1 pr-1.5 text-neutral-200">
                <span>{exe}</span>
                <button
                  onClick={() => handleRemoveExe(exe)}
                  title={`Remove ${exe}`}
                  aria-label={`Remove ${exe}`}
                  className="rounded-full p-0.5 text-neutral-500 transition hover:text-rose-400"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </section>
        </div>
      )}
    </div>
  );
};
