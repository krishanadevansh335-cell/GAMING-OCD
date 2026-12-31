import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Disc3,
  Download,
  Pause,
  Play,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react';
import { SAMPLE_DOWNLOADS, SAMPLE_TRACKS, type SampleGame } from '../data/mockData';
import { GlassSurface } from './Glass';

interface HomeViewProps {
  games: SampleGame[];
  selectedGame: SampleGame;
  onSelect: (game: SampleGame) => void;
  onOpenDetails: (game: SampleGame) => void;
  onLaunch: (game: SampleGame) => void;
  rotationPaused: boolean;
  onTogglePause: () => void;
  onStep: (delta: number) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  games,
  selectedGame,
  onSelect,
  onOpenDetails,
  onLaunch,
  rotationPaused,
  onTogglePause,
  onStep,
}) => {
  const [playingTrack, setPlayingTrack] = useState(0);
  const [musicOn, setMusicOn] = useState(false);

  const totalHours = games.reduce((sum, g) => sum + g.hours, 0);
  const pct = Math.min(100, Math.round((selectedGame.hours / totalHours) * 100));

  return (
    <div className="lg-fade-in flex flex-col gap-3.5 pb-4">
      {/* Main Hero Banner */}
      <GlassSurface panel className="relative flex min-h-[258px] flex-col justify-end overflow-hidden p-6 sm:p-7">
        <div
          className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-55"
          style={{ backgroundImage: `url(${selectedGame.artwork})`, filter: selectedGame.artFilter }}
        />
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'linear-gradient(90deg, rgba(16,6,10,0.88) 0%, rgba(16,6,10,0.45) 58%, rgba(16,6,10,0.22) 100%)',
          }}
        />

        <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-xl">
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--lg-accent-soft)] px-2.5 py-0.5 font-semibold text-[var(--lg-accent-2)]">
                <Sparkles size={11} /> {selectedGame.genre}
              </span>
              <span className="rounded-full border border-white/15 bg-black/30 px-2.5 py-0.5 text-white/85">
                {selectedGame.storefront}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/30 px-2.5 py-0.5 text-white/85">
                <ShieldCheck size={11} className="text-[var(--lg-accent)]" /> Bazzite: {selectedGame.bazzite}
              </span>
            </div>

            <h1 className={`${selectedGame.fontClass} text-4xl font-bold leading-tight text-white drop-shadow sm:text-5xl`}>
              {selectedGame.title}
            </h1>
            <p className="mt-1.5 text-xs text-white/80">{selectedGame.description}</p>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onLaunch(selectedGame)}
                className="lg-btn lg-btn-ghost lg-focus inline-flex items-center gap-2 border-white/30 bg-white/15 px-5 py-2.5 text-xs font-semibold text-white hover:bg-white/25"
              >
                {selectedGame.installed ? <Play size={14} fill="currentColor" /> : <Download size={14} />}
                {selectedGame.installed ? 'Play' : 'Install'}
              </button>
              <button
                type="button"
                onClick={() => onOpenDetails(selectedGame)}
                className="lg-btn lg-btn-ghost lg-focus px-4 py-2.5 text-xs font-medium"
              >
                Game Details
              </button>
            </div>
          </div>

          {/* Minimal Carousel Indicators */}
          <div className="flex items-center gap-2 rounded-full border border-white/15 bg-black/30 px-2.5 py-1.5 backdrop-blur-md">
            <button type="button" onClick={() => onStep(-1)} aria-label="Previous" className="text-white/75 hover:text-white">
              <ChevronLeft size={14} />
            </button>
            <div className="flex items-center gap-1.5">
              {games.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onSelect(g)}
                  aria-label={`Select ${g.title}`}
                  className={`h-1.5 rounded-full transition-all ${
                    g.id === selectedGame.id ? 'w-6 bg-[var(--lg-accent)]' : 'w-1.5 bg-white/35 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
            <button type="button" onClick={() => onStep(1)} aria-label="Next" className="text-white/75 hover:text-white">
              <ChevronRight size={14} />
            </button>
            <button
              type="button"
              onClick={onTogglePause}
              aria-label={rotationPaused ? 'Resume rotation' : 'Pause rotation'}
              className="ml-1 border-l border-white/15 pl-2 text-white/80 hover:text-white"
            >
              {rotationPaused ? <Play size={11} fill="currentColor" /> : <Pause size={11} />}
            </button>
          </div>
        </div>
      </GlassSurface>

      {/* Continue Playing — Rounded Portrait Game Cards */}
      <section>
        <div className="mb-2 flex items-center justify-between px-1">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--lg-muted)]">Continue Playing</h2>
          <span className="text-[11px] text-[var(--lg-muted)]">Click to shift ambient theme &amp; wallpaper</span>
        </div>
        <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
          {games.map((game) => {
            const active = game.id === selectedGame.id;
            return (
              <div
                key={game.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelect(game)}
                onDoubleClick={() => onOpenDetails(game)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(game);
                  }
                }}
                className={`lg-card-lift lg-focus group relative flex h-[220px] flex-col justify-end overflow-hidden rounded-[var(--lg-radius-card)] border text-left ${
                  active
                    ? 'border-[var(--lg-accent)] shadow-[0_0_0_1px_var(--lg-accent),0_18px_40px_rgba(0,0,0,0.48)]'
                    : 'border-white/15 shadow-lg hover:border-white/35'
                }`}
              >
                <img
                  src={game.artwork}
                  alt={game.title}
                  className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  style={{ filter: game.artFilter }}
                />
                {/* Glass info overlay */}
                <div className="relative z-10 m-2 rounded-2xl border border-white/15 bg-black/45 p-2.5 backdrop-blur-xl transition-transform duration-300 group-hover:translate-y-0">
                  <p className={`${game.fontClass} truncate text-sm font-bold text-white`}>{game.title}</p>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-white/75">
                    <span>{game.lastPlayed}</span>
                    <span className="tabular-nums">{game.progress > 0 ? `${game.progress}%` : game.storefront}</span>
                  </div>
                  {game.progress > 0 && (
                    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/15">
                      <div className="h-full rounded-full" style={{ width: `${game.progress}%`, backgroundColor: 'var(--lg-accent)' }} />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Bottom Widgets: Music Player + Circular Playtime Stats + Active Downloads */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
        {/* Music Player Widget */}
        <GlassSurface className="flex flex-col justify-between gap-3 p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--lg-muted)]">
              <Disc3 size={14} className="text-[var(--lg-accent)]" /> Music Player
            </h3>
            <span className="text-[10px] text-[var(--lg-muted)]">Sample</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--lg-accent-soft)] text-[var(--lg-accent)]">
              <Disc3 size={20} className={musicOn ? 'animate-spin' : ''} style={{ animationDuration: '6s' }} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-[var(--lg-text)]">{SAMPLE_TRACKS[playingTrack].title}</p>
              <p className="truncate text-[11px] text-[var(--lg-muted)]">
                {SAMPLE_TRACKS[playingTrack].artist} · {SAMPLE_TRACKS[playingTrack].duration}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-center gap-3">
            <button type="button" aria-label="Previous track" onClick={() => setPlayingTrack((i) => (i - 1 + SAMPLE_TRACKS.length) % SAMPLE_TRACKS.length)} className="lg-btn lg-btn-ghost flex h-8 w-8 items-center justify-center">
              <SkipBack size={14} />
            </button>
            <button type="button" aria-label={musicOn ? 'Pause' : 'Play'} onClick={() => setMusicOn((v) => !v)} className="lg-btn lg-btn-accent flex h-9 w-9 items-center justify-center rounded-full">
              {musicOn ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}
            </button>
            <button type="button" aria-label="Next track" onClick={() => setPlayingTrack((i) => (i + 1) % SAMPLE_TRACKS.length)} className="lg-btn lg-btn-ghost flex h-8 w-8 items-center justify-center">
              <SkipForward size={14} />
            </button>
          </div>
        </GlassSurface>

        {/* Organic Multi-Layer Wavy Statistics Orb Widget */}
        <GlassSurface className="flex flex-col items-center justify-between gap-3 px-5 py-4">
          <div className="relative flex h-[146px] w-[146px] items-center justify-center">
            <svg viewBox="0 0 200 200" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
              <defs>
                <linearGradient id="orbGradRed" x1="0%" y1="0%" x2="100%" y2="85%">
                  <stop offset="0%" stopColor="#ef5350" />
                  <stop offset="100%" stopColor="#a02535" />
                </linearGradient>
                <linearGradient id="orbGradGold" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fff6d6" />
                  <stop offset="50%" stopColor="#edd6a6" />
                  <stop offset="100%" stopColor="#b99062" />
                </linearGradient>
                <linearGradient id="orbGradViolet" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#7c6be6" />
                  <stop offset="55%" stopColor="#b1a1ff" />
                  <stop offset="100%" stopColor="#6c5cc7" />
                </linearGradient>
              </defs>
              {/* Layer C — bold violet bottom lobe */}
              <path
                className="lg-orb-wave-c"
                d="M100 10 C130 22 162 2 178 36 C194 70 198 112 176 146 C154 180 124 198 88 188 C52 178 24 190 14 148 C4 106 16 74 36 42 C56 10 74 0 100 10 Z"
                fill="url(#orbGradViolet)"
                opacity="0.92"
                transform="rotate(155 100 100)"
              />
              {/* Layer B — pronounced champagne-gold side flares */}
              <path
                className="lg-orb-wave-b"
                d="M100 14 C132 0 156 26 178 52 C200 78 196 124 172 152 C148 180 118 196 86 184 C54 172 18 164 12 126 C6 88 20 52 46 30 C72 8 76 26 100 14 Z"
                fill="url(#orbGradGold)"
                opacity="0.95"
                transform="rotate(24 100 100)"
              />
              {/* Layer A — crimson-coral undulating top wave */}
              <path
                className="lg-orb-wave-a"
                d="M100 6 C128 24 166 12 178 54 C190 96 178 140 152 166 C126 192 98 176 68 182 C38 188 14 148 18 106 C22 64 38 34 66 16 C82 6 88 -2 100 6 Z"
                fill="url(#orbGradRed)"
                opacity="0.9"
              />
            </svg>

            {/* Dark inner circular core */}
            <div
              className="relative z-10 flex h-[86px] w-[86px] flex-col items-center justify-center rounded-full border border-white/15 shadow-[inset_0_2px_16px_rgba(0,0,0,0.6),0_10px_28px_rgba(0,0,0,0.5)]"
              style={{ backgroundColor: 'rgba(26, 9, 14, 0.96)' }}
            >
              <span className="text-[9px] font-medium tracking-wide text-[var(--lg-accent)]">Total hours</span>
              <span className="mt-0.5 text-lg font-bold tracking-tight text-[#fff8f0] tabular-nums">
                {totalHours.toFixed(0)}h
              </span>
            </div>
          </div>

          {/* 3 Circular Game Badges underneath */}
          <div className="flex w-full items-center justify-around gap-2">
            {[
              { game: games[0], bg: '#b83236', fg: '#ffffff', Icon: Swords },
              { game: games[1], bg: '#f6ecc4', fg: '#1b1113', Icon: Zap },
              { game: games[2], bg: '#7b6ad8', fg: '#ffffff', Icon: Crosshair },
            ].map(({ game, bg, fg, Icon }) => (
              <button
                key={game.id}
                type="button"
                onClick={() => onSelect(game)}
                title={game.title}
                className="lg-focus group flex flex-col items-center gap-1 rounded-xl"
              >
                <span
                  className="flex h-9 w-9 items-center justify-center rounded-full shadow-md transition-transform duration-200 group-hover:scale-110"
                  style={{ backgroundColor: bg, color: fg }}
                >
                  <Icon size={16} strokeWidth={2.2} />
                </span>
                <span className="font-mono text-[11px] font-semibold text-[var(--lg-text)] tabular-nums">
                  {game.hours.toFixed(0)}h
                </span>
              </button>
            ))}
          </div>
        </GlassSurface>

        {/* Active Downloads Widget */}
        <GlassSurface className="flex flex-col justify-between gap-2.5 p-4">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--lg-muted)]">
              <Download size={14} className="text-[var(--lg-accent)]" /> Active Downloads
            </h3>
            <span className="text-[10px] text-[var(--lg-muted)]">Sample</span>
          </div>
          <div className="space-y-2.5">
            {SAMPLE_DOWNLOADS.map((d) => (
              <div key={d.id} className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="truncate font-medium text-[var(--lg-text)]">{d.title}</span>
                  <span className="shrink-0 font-mono text-[var(--lg-accent-2)] tabular-nums">{d.speed}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
                  <div className="h-full rounded-full" style={{ width: `${d.progress}%`, backgroundColor: 'var(--lg-accent)' }} />
                </div>
              </div>
            ))}
          </div>
        </GlassSurface>
      </div>
    </div>
  );
};
