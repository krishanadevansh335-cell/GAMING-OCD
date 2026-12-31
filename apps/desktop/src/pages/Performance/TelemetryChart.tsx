import { useEffect, useRef, useState } from 'react';

function pathFor(values: number[], ceiling: number) {
  const points = values.map((v, i) => [i * 300 / Math.max(1, values.length - 1), 66 - Math.min(1, Math.max(0, v / ceiling)) * 58]);
  if (points.length < 2) return '';
  let path = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i];
    const [nx, ny] = points[i + 1];
    path += ` Q ${x} ${y} ${(x + nx) / 2} ${(y + ny) / 2}`;
  }
  return `${path} L ${points[points.length - 1][0]} ${points[points.length - 1][1]}`;
}

export function TelemetryChart({ values, ceiling = 100, label }: { values: number[]; ceiling?: number; label: string }) {
  const current = useRef<number[]>([]);
  const [drawn, setDrawn] = useState<number[]>([]);
  useEffect(() => {
    const target = values.slice(-60);
    if (target.length < 2) { current.current = target; setDrawn(target); return; }
    const previous = current.current;
    const start = target.map((_, i) => previous[Math.max(0, i + previous.length - target.length)] ?? target[i]);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      current.current = target; setDrawn(target); return;
    }
    let frame = 0;
    let began: number | undefined;
    function animate(now: number) {
      began ??= now;
      const t = Math.min(1, (now - began) / 450);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = target.map((v, i) => start[i] + (v - start[i]) * eased);
      current.current = next;
      setDrawn(next);
      if (t < 1) frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [values]);
  const path = pathFor(drawn, ceiling);
  return <svg className="gcc-telemetry-chart" viewBox="0 0 300 72" preserveAspectRatio="none" role="img" aria-label={label}>
    {[18, 42, 66].map(y => <line key={y} x1="0" x2="300" y1={y} y2={y} className="gcc-chart-grid" />)}
    {path && <><path d={`${path} L 300 72 L 0 72 Z`} className="gcc-chart-fill" /><path d={path} className="gcc-chart-line" /></>}
  </svg>;
}
