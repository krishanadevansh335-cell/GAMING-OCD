import { useEffect, useRef, useState } from 'react';
import type { CameraFeed } from './useRoomCamera';

export function CameraTile({ feed }: { feed: CameraFeed }) {
  const video = useRef<HTMLVideoElement>(null);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    const element = video.current;
    if (!element || hidden) return;
    feed.track.attach(element);
    element.muted = true;
    void element.play().catch(() => {});
    return () => { feed.track.detach(element); };
  }, [feed.track, hidden]);
  return <article className="voice-camera-tile">
    {!hidden && <video ref={video} autoPlay playsInline muted aria-label={feed.name + ' camera'} />}
    <div><b>{feed.name}{feed.local ? ' (you)' : ''}</b>
      {!feed.local && <button type="button" onClick={() => setHidden(v => !v)}>{hidden ? 'Show locally' : 'Hide locally'}</button>}
    </div>
    {hidden && <p>Camera hidden locally</p>}
  </article>;
}
