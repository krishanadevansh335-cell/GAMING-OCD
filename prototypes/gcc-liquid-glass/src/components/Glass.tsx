import React, { useEffect, useState } from 'react';
import type { SampleGame, ThemeMode } from '../data/mockData';

/** Minimal geometric GCC controller emblem */
export const GccLogo: React.FC<{ size?: number }> = ({ size = 28 }) => (
  <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true">
    <rect
      x="2"
      y="2"
      width="32"
      height="32"
      rx="10"
      fill="var(--lg-accent-soft)"
      stroke="rgba(var(--lg-border-rgb), 0.28)"
      strokeWidth="1.2"
    />
    <path
      d="M11.6 13.5h12.8c2.4 0 4.1 1.9 4.4 4.3l.6 4.4c.25 1.85-1.18 3.3-2.9 3.3-1.05 0-2-.56-2.55-1.46l-1.1-1.84a2 2 0 0 0-1.72-.98h-6.26a2 2 0 0 0-1.72.98l-1.1 1.84c-.55.9-1.5 1.46-2.55 1.46-1.72 0-3.15-1.45-2.9-3.3l.6-4.4c.3-2.4 2-4.3 4.4-4.3Z"
      stroke="var(--lg-accent)"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path d="M12.5 17.8h3.6M14.3 16v3.6" stroke="var(--lg-text)" strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="22.1" cy="17.1" r="1.05" fill="var(--lg-accent)" />
    <circle cx="24.2" cy="18.9" r="1.05" fill="var(--lg-accent-2)" />
  </svg>
);

interface GlassSurfaceProps extends React.HTMLAttributes<HTMLDivElement> {
  panel?: boolean;
  sheen?: boolean;
}

/** Reusable Liquid Glass container with optional subtle cursor-tracked sheen */
export const GlassSurface: React.FC<GlassSurfaceProps> = ({
  panel = false,
  sheen = true,
  className = '',
  onMouseMove,
  children,
  ...rest
}) => (
  <div
    className={`lg-glass ${panel ? 'lg-glass-panel' : ''} ${sheen ? 'lg-glass-sheen' : ''} ${className}`}
    onMouseMove={(e) => {
      if (sheen) {
        const rect = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--mx', `${((e.clientX - rect.left) / rect.width) * 100}%`);
        e.currentTarget.style.setProperty('--my', `${((e.clientY - rect.top) / rect.height) * 100}%`);
      }
      onMouseMove?.(e);
    }}
    {...rest}
  >
    {children}
  </div>
);

interface WallpaperStageProps {
  game: SampleGame;
  customWallpaper: string | null;
  allGames: SampleGame[];
  theme: ThemeMode;
  brightness: number;
  ambientIntensity: number;
  reducedMotion: boolean;
}

/** Full-bleed dynamic wallpaper extending behind all glass panels and navigation */
export const WallpaperStage: React.FC<WallpaperStageProps> = ({
  game,
  customWallpaper,
  allGames,
  theme,
  brightness,
  ambientIntensity,
  reducedMotion,
}) => {
  const activeUrl = customWallpaper || game.artwork;
  const [shown, setShown] = useState(activeUrl);
  const [prev, setPrev] = useState<string | null>(null);

  useEffect(() => {
    Array.from(new Set(allGames.map((g) => g.artwork))).forEach((src) => {
      const img = new Image();
      img.src = src;
    });
  }, [allGames]);

  useEffect(() => {
    if (activeUrl === shown) return;
    setPrev(shown);
    setShown(activeUrl);
    const t = window.setTimeout(() => setPrev(null), reducedMotion ? 0 : 700);
    return () => window.clearTimeout(t);
  }, [activeUrl, shown, reducedMotion]);

  const filter = customWallpaper
    ? `brightness(${brightness})`
    : `${game.artFilter} brightness(${brightness})`;

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      {prev && !reducedMotion && (
        <div
          className="absolute inset-0 bg-cover bg-center opacity-0 transition-opacity duration-700"
          style={{ backgroundImage: `url(${prev})`, filter }}
        />
      )}
      <div
        key={shown}
        className={`absolute inset-0 scale-[1.03] bg-cover bg-center ${reducedMotion ? '' : 'transition-all duration-700 ease-out'}`}
        style={{ backgroundImage: `url(${shown})`, filter }}
      />
      {/* Dominant-color ambient lighting glow (pure CSS, zero shader overhead) */}
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{
          opacity: ambientIntensity,
          background: `radial-gradient(ellipse 65% 52% at 68% 24%, var(--lg-ambient-1), transparent 70%),
                       radial-gradient(ellipse 58% 48% at 18% 82%, var(--lg-ambient-2), transparent 68%)`,
        }}
      />
      {/* Adaptive dark readability vignette preserving theme identity */}
      <div
        className="absolute inset-0"
        style={{
          background:
            theme === 'emerald'
              ? 'linear-gradient(120deg, rgba(5,9,7,0.86) 0%, rgba(5,9,7,0.38) 52%, rgba(5,9,7,0.72) 100%)'
              : 'linear-gradient(120deg, rgba(25,9,14,0.84) 0%, rgba(25,9,14,0.32) 52%, rgba(25,9,14,0.72) 100%)',
        }}
      />
    </div>
  );
};
