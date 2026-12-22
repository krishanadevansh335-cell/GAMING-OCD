import React, { useEffect, useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import { VoiceScreenShare } from './useVoiceRoom';

interface Props {
  share: VoiceScreenShare;
  focused: boolean;
  onFocus: () => void;
}

export const VoiceScreenShareTile: React.FC<Props> = ({ share, focused, onFocus }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [resolution, setResolution] = useState('Waiting for video…');

  useEffect(() => {
    const track = share.track;
    const video = videoRef.current;
    if (!track || !video) return;
    const element = track.attach(video);
    element.autoplay = true;
    (element as HTMLVideoElement).playsInline = true;
    const update = () => {
      const settings = track.mediaStreamTrack.getSettings();
      const width = video.videoWidth || settings.width;
      const height = video.videoHeight || settings.height;
      const fps = settings.frameRate;
      if (width && height) setResolution(`${width}×${height}${fps ? ` · ${Math.round(fps)} FPS` : ''}`);
    };
    video.addEventListener('loadedmetadata', update);
    const timer = window.setInterval(update, 1000);
    void element.play().catch(() => {});
    update();
    return () => {
      window.clearInterval(timer);
      video.removeEventListener('loadedmetadata', update);
      track.detach(video);
    };
  }, [share.track]);

  return <button type="button" className={`voice-share-tile ${focused ? 'voice-share-tile-focused' : ''}`} onClick={onFocus} aria-label={`Focus ${share.name}'s screen`}>
    {share.isLocal || !share.track ? <div className="voice-share-placeholder"><Maximize2 size={25}/><span>{share.isLocal ? 'Your screen is being shared' : 'Connecting to screen…'}</span></div> : <video ref={videoRef} muted playsInline autoPlay />}
    <span className="voice-share-live">LIVE</span>
    <span className="voice-share-caption"><b>{share.name}{share.isLocal ? ' (you)' : ''}</b><small>{share.isLocal ? 'Screen share' : resolution}</small></span>
  </button>;
};
