import React, { useEffect, useRef } from 'react';

export interface MagneticProps {
  /** Maximum pixel shift toward the cursor */
  strength?: number;
  className?: string;
  children: React.ReactNode;
}

/**
 * Fancy Components–inspired subtle magnetic cursor attraction.
 * Direct DOM transform updates (zero React re-renders, respects reduced motion).
 */
export const Magnetic: React.FC<MagneticProps> = ({
  strength = 6,
  className = '',
  children,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const reducedRef = useRef(false);

  useEffect(() => {
    reducedRef.current =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (reducedRef.current || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const dx = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const dy = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    ref.current.style.transform = `translate(${dx * strength}px, ${dy * strength}px)`;
  };

  const handleLeave = () => {
    if (ref.current) ref.current.style.transform = 'translate(0px, 0px)';
  };

  return (
    <div
      ref={ref}
      className={`gcc-magnetic ${className}`}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
    >
      {children}
    </div>
  );
};
