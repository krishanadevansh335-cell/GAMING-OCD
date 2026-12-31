import React from 'react';

export interface BlurFadeProps extends React.HTMLAttributes<HTMLDivElement> {
  delayMs?: number;
  durationMs?: number;
  offsetY?: number;
  children: React.ReactNode;
}

/**
 * Magic UI–inspired smooth blur-to-crisp entrance reveal.
 */
export const BlurFade: React.FC<BlurFadeProps> = ({
  delayMs = 0,
  durationMs = 420,
  offsetY = 12,
  className = '',
  style,
  children,
  ...rest
}) => (
  <div
    className={`gcc-blur-fade ${className}`}
    style={
      {
        '--bf-delay': `${delayMs}ms`,
        '--bf-duration': `${durationMs}ms`,
        '--bf-y': `${offsetY}px`,
        ...style,
      } as React.CSSProperties
    }
    {...rest}
  >
    {children}
  </div>
);
