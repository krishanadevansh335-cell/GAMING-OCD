import React, { useEffect, useState } from 'react';

export interface NumberTickerProps {
  value: number;
  durationMs?: number;
  decimals?: number;
  suffix?: string;
  className?: string;
}

/**
 * Magic UI–inspired smooth count-up ticker with tabular numerals.
 */
export const NumberTicker: React.FC<NumberTickerProps> = ({
  value,
  durationMs = 650,
  decimals = 0,
  suffix = '',
  className = '',
}) => {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setDisplay(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(value * eased);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, durationMs]);

  return (
    <span className={`tabular-nums ${className}`}>
      {display.toFixed(decimals)}
      {suffix}
    </span>
  );
};
