import React, { useEffect, useState } from 'react';
import { AudioLines, Headphones, Maximize, Mic, MicOff, MonitorUp, MonitorX, Phone, VolumeX } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { VoiceMember, VoiceScreenShare } from './useVoiceRoom';
import { VoiceScreenShareTile } from './VoiceScreenShareTile';
import { VoiceConnectionStatus } from './voiceState';
import { WindowSharePicker } from './WindowSharePicker';
import { VoiceMicControls } from './VoiceMicControls';
import { shortcutLabel, type TalkSettings } from './pushToTalk';
import { ListenerAudioControls } from './ListenerAudioControls';
import { defaultListenerAudio, listenerAudioKey, type ListenerAudioKind, type ListenerAudioLevel } from './listenerAudio';

interface VoiceController {
  status: VoiceConnectionStatus;
  members: VoiceMember[];
  muted: boolean;
  deafened: boolean;
  error: string | null;
  playbackBlocked: boolean;
  screenShares: VoiceScreenShare[];
  focusedShareId: string | null;
  fullHdCapture: boolean;
  setFullHdCapture: (enabled: boolean) => void;
  screenContentHint: 'motion' | 'detail';
  setScreenContentHint: (hint: 'motion' | 'detail') => void;
  toggleMute: () => Promise<void>;
  toggleDeafen: () => void;
  toggleScreenShare: (useSystemPicker?: boolean) => Promise<void>;
  windowPickerOpen: boolean;
  windowShareStarting: boolean;
  setWindowPickerOpen: (open: boolean) => void;
  shareWindow: (hwnd: number, sound: boolean) => Promise<void>;
  soundStatus: string;
  sharePerformance: string;
  focusScreenShare: (id: string | null) => void;
  enableAudioPlayback: () => Promise<void>;
  noiseSuppression: boolean;
  noiseSuppressionSupported: boolean;
  noiseSuppressionPending: boolean;
  noiseSuppressionError: string;
  setNoiseSuppression: (enabled: boolean) => Promise<void>;
  getActiveMicrophone: () => MediaStreamTrack | null;
  talkSettings: TalkSettings;
  talkHeld: boolean;
  listenerAudio: ReadonlyMap<string, ListenerAudioLevel>;
  changeListenerAudio: (key: string, value: Partial<ListenerAudioLevel>) => void;
}

interface Props {
  canJoin?: boolean;
  roomName: string;
  participants: Array<{ identity: string; name: string }>;
  occupancyUnavailable: boolean;
  occupancyLoaded: boolean;
  notice?: string;
  voice: VoiceController;
  onJoin: () => void;
  onLeave: () => void;
}

export const VoiceRoomStage: React.FC<Props> = ({ roomName, participants, occupancyUnavailable, occupancyLoaded, notice, canJoin = true, voice, onJoin, onLeave }) => {
  const [fullscreen, setFullscreen] = useState(false);
  const joined = voice.status === 'connected' || voice.status === 'reconnecting';
  const focusedShare = voice.screenShares.find(share => share.id === voice.focusedShareId);
  const sharingScreen = voice.screenShares.some(share => share.isLocal);
  const screenShareLabel = sharingScreen ? 'Stop sharing screen' : 'Share screen';
  const localMember = voice.members.find(member => member.isLocal);
  const audioControls = (kind: ListenerAudioKind, identity: string, name: string) => {
    const key = listenerAudioKey(kind, identity);
    return <ListenerAudioControls kind={kind} name={name} level={voice.listenerAudio.get(key) ?? defaultListenerAudio}
      change={value => voice.changeListenerAudio(key, value)} />;
  };
  const streamControls = (share: VoiceScreenShare) => share.hasAudio && !share.isLocal
    ? audioControls('stream', share.identity, share.name) : undefined;
  const shortcut = voice.talkSettings.mode === 'push-to-talk' ? voice.talkSettings.shortcut : null;
  const transmitting = voice.status === 'connected' && voice.talkHeld && localMember?.muted === false && !voice.muted && !voice.deafened;

  const setNativeFullscreen = async (enabled: boolean) => {
    try {
      await getCurrentWindow().setFullscreen(enabled);
      setFullscreen(enabled);
    } catch {
      // The control remains usable in a regular app window if the platform rejects fullscreen.
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !voice.focusedShareId) return;
      event.preventDefault();
      if (fullscreen) void setNativeFullscreen(false);
      else voice.focusScreenShare(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreen, voice.focusedShareId, voice.focusScreenShare]);

  useEffect(() => {
    if (joined) return;
    if (fullscreen) void setNativeFullscreen(false);
    if (voice.focusedShareId) voice.focusScreenShare(null);
  }, [joined, fullscreen, voice.focusedShareId, voice.focusScreenShare]);

  if (!joined) return <div className="voice-lobby">
    <div className="voice-lobby-card"><div className="voice-pulse"><AudioLines size={30}/></div><h1>{roomName}</h1>
      <p>{voice.status === 'connecting' ? 'Connecting to voice room…' : 'Join the room to talk and view screen shares.'}</p>
      {voice.error && <p className="voice-notice">{voice.error}</p>}
      {notice && !voice.error && <p className="voice-notice">{notice}</p>}
      <div className="voice-lobby-occupants"><b>IN THIS CHANNEL</b>{participants.length ? participants.map(item => <span key={item.identity}>{item.name} · {item.identity.split('-').pop()?.slice(-4)}</span>) : <span>{occupancyUnavailable ? 'Presence unavailable' : occupancyLoaded ? 'No one is here yet' : 'Checking participants…'}</span>}</div>
      <button className="join-voice-button" disabled={!canJoin || voice.status === 'connecting'} onClick={onJoin}>{voice.status === 'connecting' ? 'Connecting…' : 'Join voice channel'}</button>
    </div>
  </div>;

  return <div className={`voice-room-stage ${focusedShare ? 'voice-room-stage-focused' : ''}`}>
    {focusedShare ? <>
      <header className="voice-focus-heading"><b>{focusedShare.name}&apos;s Screen</b><span>{focusedShare.track ? 'Live screen share' : 'Connecting…'}</span><button title={fullscreen ? 'Exit full screen' : 'Full screen'} onClick={() => void setNativeFullscreen(!fullscreen)}><Maximize size={18}/></button></header>
      {focusedShare.hasAudio && !focusedShare.isLocal && <div className="voice-focus-audio">{streamControls(focusedShare)}</div>}
    </> : (
      <div className="voice-stage-heading"><div className="voice-pulse"><AudioLines size={27}/></div><h1>{roomName}</h1><p>{voice.status === 'reconnecting' ? 'Reconnecting…' : 'Connected to voice room'}</p></div>
    )}
    <div className={`voice-content-grid${focusedShare ? ' voice-focus-grid' : ''}`}>
        {!focusedShare && voice.members.map(member => <div className={`voice-member ${member.speaking ? 'voice-member-speaking' : ''}`} key={member.identity}>
          <div className="social-avatar tone-violet">{member.name.slice(0, 1).toUpperCase()}<i className={member.isLocal ? 'self-online' : ''}/></div>
          <b>{member.name}{member.isLocal ? ' (you)' : ''}</b>
          <span>{member.muted ? 'Muted' : member.speaking ? 'Speaking' : 'Listening'}</span>
          {!member.isLocal && <details className="voice-listener-menu">
            <summary aria-label={`Voice controls for ${member.name}`}>Voice controls</summary>
            {audioControls('voice', member.identity, member.name)}
          </details>}
        </div>)}
        {voice.screenShares.map(share => {
          const focused = share.id === focusedShare?.id;
          return <VoiceScreenShareTile key={share.id} share={share} focused={focused}
            onFocus={() => { if (!focused) voice.focusScreenShare(share.id); }}
            audioControls={focused ? undefined : streamControls(share)} />;
        })}
    </div>
    {voice.error && <p className="voice-notice voice-stage-error">{voice.error}</p>}
    {voice.playbackBlocked && <button className="join-voice-button voice-playback-retry" onClick={() => void voice.enableAudioPlayback()}>Enable audio playback</button>}
    {voice.windowPickerOpen && voice.status === 'connected' && <WindowSharePicker
      close={() => voice.setWindowPickerOpen(false)}
      share={(hwnd, sound) => void voice.shareWindow(hwnd, sound)}
      shareScreen={() => { voice.setWindowPickerOpen(false); void voice.toggleScreenShare(true); }}
    />}
    {voice.windowShareStarting && <p className="voice-notice" role="status">Starting screen share…</p>}
    {!sharingScreen && <label className="text-xs"><input type="checkbox" checked={voice.fullHdCapture} disabled={voice.windowShareStarting} onChange={event => voice.setFullHdCapture(event.target.checked)} /> Share in Full HD (1080p, 30 FPS)</label>}
    {!sharingScreen && <label className="text-xs"> Share content <select value={voice.screenContentHint} onChange={event => voice.setScreenContentHint(event.target.value === 'detail' ? 'detail' : 'motion')}><option value="motion">Motion / games</option><option value="detail">Text / desktop</option></select></label>}
    {voice.soundStatus && <p className="voice-notice" role="status">{voice.soundStatus}</p>}
    {voice.sharePerformance && <p className="text-xs text-neutral-400">{voice.sharePerformance}</p>}
    <div className="voice-control-dock"><div className="voice-control-status"><span className="connection-dot"/><div><b>{voice.status === 'reconnecting' ? 'Reconnecting' : 'Connected'}</b><small>GCC Playroom / {roomName} · {voice.members.length} participant{voice.members.length === 1 ? '' : 's'}</small>
      {shortcut && <small role="status" className={transmitting ? 'voice-push-to-talk-active' : undefined}>
        {voice.deafened ? 'Deafened' : voice.muted ? 'Mic muted' : transmitting ? 'Transmitting' : `Hold ${shortcutLabel(shortcut)} to talk`}
      </small>}
    </div></div><div className="voice-controls">
      <button className={voice.muted ? 'control-active' : ''} title={voice.muted ? 'Unmute microphone' : 'Mute microphone'} onClick={() => void voice.toggleMute()}>{voice.muted ? <MicOff size={18}/> : <Mic size={18}/>}</button>
      <button className={voice.deafened ? 'control-active' : ''} title={voice.deafened ? 'Undeafen' : 'Deafen'} onClick={voice.toggleDeafen}>{voice.deafened ? <VolumeX size={18}/> : <Headphones size={18}/>}</button>
      <button disabled={voice.windowShareStarting} className={sharingScreen ? 'voice-sharing-active' : ''} title={screenShareLabel} aria-label={screenShareLabel} onClick={() => void voice.toggleScreenShare()}>{sharingScreen ? <MonitorX size={18}/> : <MonitorUp size={18}/>}</button>
      <VoiceMicControls voice={voice} speaking={localMember?.speaking ?? false} />
      <button className="leave-call" onClick={onLeave} title="Leave voice"><Phone size={18}/></button>
    </div></div>
  </div>;
};
