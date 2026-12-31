import React from 'react';

export interface BorderBeamProps {
  /** Animation loop duration in seconds */
  duration?: number;
  /** Primary highlight color */
  colorFrom?: string;
  /** Secondary highlight color */
  colorTo?: string;
  /** Beam opacity (0 - 1) */
  opacity?: number;
  className?: string;
  children: React.ReactNode;
}

/**
 * Magic UI–inspired traveling conic border beam (pure CSS, zero runtime JS loop).
 */
export const BorderBeam: React.FC<BorderBeamProps> = ({
  duration = 9,
  colorFrom = '#ff4d6d',
  colorTo = '#ffd166',
  opacity = 0.78,
  className = '',
  children,
}) => (
  <div
    className={`gcc-border-beam ${className}`}
    style={
      {
        '--beam-duration': `${duration}s`,
        '--beam-color-from': colorFrom,
        '--beam-color-to': colorTo,
        '--beam-opacity': opacity,
      } as React.CSSProperties
    }
  >
    {children}
  </div>
);
