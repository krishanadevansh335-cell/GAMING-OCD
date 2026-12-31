import React, { useEffect } from 'react';
import {
  Bell,
  Cpu,
  Headphones,
  Home,
  Library,
  Monitor,
  Palette,
  Play,
  Power,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import type { SampleGame, ThemeMode } from '../data/mockData';
import { GccLogo, GlassSurface } from './Glass';

interface ConsoleModeProps {
  games: SampleGame[];
  selectedGame: SampleGame;
  onSelect: (g: SampleGame) => void;
  onLaunch: (g: SampleGame) => void;
  theme: ThemeMode;
  onCycleTheme: () => void;
  onSwitchDesktop: () => void;
}

export const ConsoleMode: React.FC<ConsoleModeProps> = ({
  games,
  selectedGame,
  onSelect,
  onLaunch,
  theme,
  onCycleTheme,
  onSwitchDesktop,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const idx = games.findIndex((g) => g.id === selectedGame.id);
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        onSelect(games[(idx + 1) % games.length]);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onSelect(games[(idx - 1 + games.length) % games.length]);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        onLaunch(selectedGame);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onSwitchDesktop();
      } else if (e.key.toLowerCase() === 'y') {
        onCycleTheme();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [games, selectedGame, onSelect, onLaunch, onSwitchDesktop, onCycleTheme]);

  const idx = Math.max(0, games.findIndex((g) => g.id === selectedGame.id));
  const ordered = [...games.slice(idx), ...games.slice(0, idx)];

  return (
    <div className="relative z-10 flex h-full w-full flex-col justify-between px-8 py-6 sm:px-12 sm:py-8">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <GccLogo size={34} />
          <span className="rounded-full border border-white/15 bg-black/30 px-3 py-1 text-[11px] font-medium uppercase tracking-widest text-[var(--lg-accent-2)] backdrop-blur-md">
            Console Mode · Liquid Glass
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onCycleTheme} className="lg-btn lg-btn-ghost inline-flex items-center gap-2 px-4 py-2 text-xs font-medium">
            <Palette size={14} className="text-[var(--lg-accent)]" /> {theme}
          </button>
          <button type="button" onClick={onSwitchDesktop} className="lg-btn lg-btn-ghost inline-flex items-center gap-2 px-4 py-2 text-xs font-medium">
            <Monitor size={14} /> Desktop
          </button>
        </div>
      </header>

      <main className="lg-fade-in flex flex-col gap-7 pb-4">
        <div className="max-w-2xl">
          <div className="mb-2.5 flex items-center gap-2 text-xs">
            <span className="rounded-full bg-[var(--lg-accent-soft)] px-3 py-0.5 font-semibold text-[var(--lg-accent-2)]">{selectedGame.genre}</span>
            <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/30 px-3 py-0.5 text-white/85">
              <ShieldCheck size={12} className="text-[var(--lg-accent)]" /> {selectedGame.bazzite}
            </span>
          </div>
          <h1 className={`${selectedGame.fontClass} text-5xl font-bold text-white drop-shadow sm:text-6xl lg:text-7xl`}>
            {selectedGame.title}
          </h1>
          <div className="mt-5 flex items-center gap-4">
            <button type="button" onClick={() => onLaunch(selectedGame)} className="lg-btn lg-btn-accent inline-flex items-center gap-2 px-7 py-3.5 text-sm font-bold">
              <Play size={17} fill="currentColor" /> {selectedGame.installed ? 'Resume' : 'Install'}
            </button>
            <span className="text-sm text-white/75 tabular-nums">{selectedGame.lastPlayed} · {selectedGame.hours.toFixed(0)}h played</span>
          </div>
        </div>

        <div className="flex items-end gap-4 overflow-x-auto pb-2">
          {ordered.map((g, i) => (
            <div
              key={g.id}
              role="button"
              tabIndex={0}
              onClick={() => onSelect(g)}
              className={`lg-card-lift lg-focus relative shrink-0 overflow-hidden rounded-[var(--lg-radius-card)] border ${
                i === 0
                  ? 'h-[268px] w-[420px] border-[var(--lg-accent)] shadow-[0_0_0_1px_var(--lg-accent),0_22px_50px_rgba(0,0,0,0.55)]'
                  : 'h-[196px] w-[268px] border-white/15'
              }`}
            >
              <img src={g.artwork} alt={g.title} className="absolute inset-0 h-full w-full object-cover" style={{ filter: g.artFilter }} />
              <div className="absolute inset-x-2.5 bottom-2.5 rounded-2xl border border-white/15 bg-black/50 p-3 backdrop-blur-xl">
                <p className={`${g.fontClass} truncate text-lg font-bold text-white`}>{g.title}</p>
                <p className="text-[11px] text-white/75">{g.storefront} · {g.lastPlayed}</p>
              </div>
            </div>
          ))}
        </div>
      </main>

      <footer className="flex items-center justify-between gap-4">
        <GlassSurface sheen={false} className="flex items-center gap-1 rounded-full px-2.5 py-1.5">
          {[Home, Library, Users, Bell, Headphones, Cpu, Settings, Power].map((Icon, i) => (
            <button
              key={i}
              type="button"
              onClick={() => (i === 7 ? onSwitchDesktop() : undefined)}
              aria-label={`Console nav ${i}`}
              className={`flex h-10 w-10 items-center justify-center rounded-full ${
                i === 0 ? 'lg-btn-accent' : 'text-[var(--lg-muted)] hover:bg-white/10 hover:text-white'
              }`}
            >
              <Icon size={17} />
            </button>
          ))}
        </GlassSurface>

        <GlassSurface sheen={false} className="hidden items-center gap-4 rounded-full px-4 py-2 text-[11px] text-white/80 md:flex">
          <span><kbd className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px]">← →</kbd> Games</span>
          <span><kbd className="rounded bg-[var(--lg-accent)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--lg-accent-ink)]">A</kbd> Resume</span>
          <span><kbd className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px]">B</kbd> Desktop</span>
          <span><kbd className="rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px]">Y</kbd> Theme</span>
        </GlassSurface>
      </footer>
    </div>
  );
};
