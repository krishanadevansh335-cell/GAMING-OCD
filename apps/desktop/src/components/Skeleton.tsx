import type { CSSProperties } from 'react';
import './Skeleton.css';

/** Decorative placeholder. The containing region owns the loading announcement. */
export function Skeleton({ className = '', style, pixel = false }: { className?: string; style?: CSSProperties; pixel?: boolean }) {
  return <span aria-hidden="true" className={`gcc-skeleton ${pixel ? 'is-pixel' : ''} ${className}`} style={style} />;
}

export function GameCardSkeleton() {
  return <div className="gcc-skeleton-card" aria-hidden="true">
    <Skeleton className="gcc-skeleton-card-art" pixel />
    <div className="gcc-skeleton-card-copy"><Skeleton style={{ width: '60%' }} /><Skeleton style={{ width: '38%' }} /></div>
  </div>;
}
