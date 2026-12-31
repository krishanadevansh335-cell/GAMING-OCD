import { useEffect, useRef, useState, type ReactNode } from 'react';

// Shine Border adapted from Magic UI (MIT). See THIRD_PARTY_NOTICES.md.
export function ShineBorder() {
  return <span className="gcc-shine-border" aria-hidden="true" />;
}

// Compact status treatment adapted from Eldora UI's Animated Badge (MIT).
export function ActivityBadge({ active, children }: { active: boolean; children: ReactNode }) {
  return <span className={`gcc-activity-badge${active ? ' is-live' : ''}`}><i aria-hidden="true" />{children}</span>;
}

export function AnimatedNumber({ value, decimals = 1, suffix = '' }: { value: number; decimals?: number; suffix?: string }) {
  const current = useRef(value);
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    const from = current.current;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || from === value) {
      current.current = value;
      setDisplay(value);
      return;
    }
    let frame = 0;
    let start: number | undefined;
    function tick(now: number) {
      start ??= now;
      const progress = Math.min(1, (now - start) / 420);
      const next = from + (value - from) * (1 - Math.pow(1 - progress, 3));
      current.current = next;
      setDisplay(next);
      if (progress < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <span className="gcc-animated-number">{display.toFixed(decimals)}{suffix}</span>;
}
