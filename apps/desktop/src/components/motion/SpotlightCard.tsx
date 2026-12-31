import React, { useCallback } from 'react';

export interface SpotlightCardProps extends React.HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'article';
  spotColor?: string;
  spotSize?: number;
  children: React.ReactNode;
}

/**
 * Magic UI / Eldora UI–inspired cursor-tracking glass spotlight container.
 * Updates CSS custom properties directly (zero React re-renders on mouse move).
 */
export const SpotlightCard: React.FC<SpotlightCardProps> = ({
  as = 'div',
  spotColor = 'rgba(255, 206, 212, 0.16)',
  spotSize = 320,
  className = '',
  onMouseMove,
  style,
  children,
  ...rest
}) => {
  const handleMove = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      const rect = e.currentTarget.getBoundingClientRect();
      e.currentTarget.style.setProperty('--spot-x', `${e.clientX - rect.left}px`);
      e.currentTarget.style.setProperty('--spot-y', `${e.clientY - rect.top}px`);
      onMouseMove?.(e);
    },
    [onMouseMove],
  );

  const Tag = as;
  return (
    <Tag
      className={`gcc-spotlight-card ${className}`}
      onMouseMove={handleMove}
      style={
        {
          '--spot-color': spotColor,
          '--spot-size': `${spotSize}px`,
          ...style,
        } as React.CSSProperties
      }
      {...rest}
    >
      {children}
    </Tag>
  );
};
