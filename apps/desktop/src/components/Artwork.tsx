import { useEffect, useState } from 'react';
import { cachedArtwork } from '../services/artwork';

export function Artwork({ src, className, alt = '' }: { src: string; className?: string; alt?: string }) {
  const [resolved, setResolved] = useState<{ url: string; value: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    void cachedArtwork(src).then(value => { if (!cancelled) setResolved({ url: src, value }); })
      .catch(() => { if (!cancelled) setResolved({ url: src, value: src }); });
    return () => { cancelled = true; };
  }, [src]);
  if (failed || resolved?.url !== src) return null;
  return <img src={resolved.value} alt={alt} className={className} onError={() => setFailed(true)} />;
}
