import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HeadphoneOff, MicOff } from 'lucide-react';
import type { CameraFeed } from './useRoomCamera';
import type { VoiceMember } from './useVoiceRoom';

export function CameraTile({ member, feed, audioControls, soundEmoji }: {
  member: VoiceMember; feed?: CameraFeed; audioControls?: ReactNode; soundEmoji?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [hidden, setHidden] = useState(false);
  const track = hidden ? undefined : feed?.track;
  useEffect(() => {
    const element = video.current;
    if (!element || !track) return;
    track.attach(element);
    element.muted = true;
    void element.play().catch(() => {});
    return () => { track.detach(element); };
  }, [track]);
  return <article className={`voice-participant-tile${member.speaking ? ' is-speaking' : ''}`}>
    {track ? <video ref={video} autoPlay playsInline muted
      className={member.isLocal ? 'voice-camera-mirrored' : undefined}
      aria-label={member.name + ' camera'} /> :
      <div className="voice-participant-avatar" aria-hidden="true">{member.name.slice(0, 1).toUpperCase()}</div>}
    <div className="voice-participant-label">
      {member.muted && <MicOff size={14} aria-label="Microphone muted" />}
      {member.deafened && <HeadphoneOff size={14} aria-label="Deafened" />}
      <span>{member.name}{member.isLocal ? ' (you)' : ''}</span></div>
    {soundEmoji && <span className="voice-tile-sound-emoji" aria-label="Soundboard playing">{soundEmoji}</span>}
    {!member.isLocal && <details className="voice-tile-menu">
      <summary aria-label={`Controls for ${member.name}`}>...</summary>
      <div>{feed && <button type="button" onClick={() => setHidden(value => !value)}>{hidden ? 'Show camera locally' : 'Hide camera locally'}</button>}
        {audioControls}</div>
    </details>}
    {hidden && feed && <span className="voice-camera-hidden">Camera hidden locally</span>}
  </article>;
}
