import React, { useEffect, useState } from 'react';
import { AudioLines, Headphones, Maximize, Mic, MicOff, MonitorUp, MonitorX, Phone, VolumeX, Video, VideoOff } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { VoiceMember, VoiceScreenShare } from './useVoiceRoom';
import { VoiceScreenShareTile } from './VoiceScreenShareTile';
import { VoiceConnectionStatus } from './voiceState';
import { WindowSharePicker } from './WindowSharePicker';
import { VoiceMicControls } from './VoiceMicControls';
import { CameraTile } from './CameraTile';
import { SoundboardControls } from './SoundboardControls';
import { useSoundboardPlayback } from './useSoundboardPlayback';
import type { useRoomCamera } from './useRoomCamera';
import { shortcutLabel, type TalkSettings } from './pushToTalk';
import { ListenerAudioControls } from './ListenerAudioControls';
import { defaultListenerAudio, listenerAudioKey, type ListenerAudioKind, type ListenerAudioLevel } from './listenerAudio';

interface VoiceController {
  camera: ReturnType<typeof useRoomCamera>;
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
  soundboardRoomId?: string;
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

export const VoiceRoomStage: React.FC<Props> = ({ roomName, soundboardRoomId, participants, occupancyUnavailable, occupancyLoaded, notice, canJoin = true, voice, onJoin, onLeave }) => {
  const [fullscreen, setFullscreen] = useState(false);
  const joined = voice.status === 'connected' || voice.status === 'reconnecting';
  const soundboard = useSoundboardPlayback(voice.status === 'connected' ? soundboardRoomId : undefined, voice.deafened);
  const focusedShare = voice.screenShares.find(share => share.id === voice.focusedShareId);
  const sharingScreen = voice.screenShares.some(share => share.isLocal);
  const screenShareLabel = sharingScreen ? 'Stop sharing screen' : 'Share screen';
  const localMember = voice.members.find(member => member.isLocal);
  const tileCount = voice.members.length + voice.screenShares.length;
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
    </> : null}
    <div className={`voice-content-grid${focusedShare ? ' voice-focus-grid' : ''}`} data-tile-count={tileCount}>
        {!focusedShare && voice.members.map(member => <CameraTile key={member.identity}
          member={member} feed={voice.camera.cameraFeeds.find(feed => feed.identity === member.identity)}
          soundEmoji={soundboard.emojis[member.identity]}
          audioControls={!member.isLocal ? audioControls('voice', member.identity, member.name) : undefined} />)}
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
    {import.meta.env.DEV && voice.sharePerformance && <details className="text-xs text-neutral-400"><summary>Share diagnostics</summary>{voice.sharePerformance}</details>}
    {voice.camera.cameraError && <p className="voice-notice" role="status">{voice.camera.cameraError}</p>}
    <details className="voice-camera-settings">
      <summary>Camera settings</summary>
      <label>Camera <select value={voice.camera.deviceId} disabled={voice.camera.cameraOn || voice.camera.cameraPending}
        onFocus={() => void voice.camera.refreshDevices()} onChange={e => voice.camera.setDeviceId(e.target.value)}>
        <option value="">System default</option>
        {voice.camera.cameras.filter(d => d.deviceId && d.deviceId !== 'default').map((d, i) =>
          <option key={d.deviceId} value={d.deviceId}>{d.label || 'Camera ' + (i + 1)}</option>)}
      </select></label>
      <label>Quality <select value={voice.camera.quality} disabled={voice.camera.cameraOn || voice.camera.cameraPending}
        onChange={e => voice.camera.setQuality(e.target.value === '360p' ? '360p' : '720p')}>
        <option value="360p">360p</option><option value="720p">720p</option>
      </select></label>
      <small>Turn the camera off before changing settings.</small>
    </details>
    <div className="voice-control-dock"><div className="voice-control-status"><span className="connection-dot"/><div><b>{voice.status === 'reconnecting' ? 'Reconnecting' : 'Connected'}</b><small>GCC Playroom / {roomName} · {voice.members.length} participant{voice.members.length === 1 ? '' : 's'}</small>
      {shortcut && <small role="status" className={transmitting ? 'voice-push-to-talk-active' : undefined}>
        {voice.deafened ? 'Deafened' : voice.muted ? 'Mic muted' : transmitting ? 'Transmitting' : `Hold ${shortcutLabel(shortcut)} to talk`}
      </small>}
    </div></div><div className="voice-controls">
      <button className={voice.muted ? 'control-active' : ''} title={voice.muted ? 'Unmute microphone' : 'Mute microphone'} onClick={() => void voice.toggleMute()}>{voice.muted ? <MicOff size={18}/> : <Mic size={18}/>}</button>
      <button className={voice.deafened ? 'control-active' : ''} title={voice.deafened ? 'Undeafen' : 'Deafen'} onClick={voice.toggleDeafen}>{voice.deafened ? <VolumeX size={18}/> : <Headphones size={18}/>}</button>
      <button type="button" disabled={voice.camera.cameraPending || voice.status !== 'connected'}
        className={voice.camera.cameraOn ? 'voice-camera-active' : ''}
        title={voice.camera.cameraOn ? 'Turn off camera' : 'Turn on camera'}
        aria-label={voice.camera.cameraOn ? 'Turn off camera' : 'Turn on camera'}
        aria-pressed={voice.camera.cameraOn} aria-busy={voice.camera.cameraPending}
        onClick={() => void voice.camera.toggleCamera()}>
        {voice.camera.cameraOn ? <Video size={18} fill="currentColor"/> : <VideoOff size={18}/>}
      </button>
      <button disabled={voice.windowShareStarting} className={sharingScreen ? 'voice-sharing-active' : ''} title={screenShareLabel} aria-label={screenShareLabel} onClick={() => void voice.toggleScreenShare()}>{sharingScreen ? <MonitorX size={18}/> : <MonitorUp size={18}/>}</button>
      <SoundboardControls room={voice.status === 'connected' ? soundboardRoomId : undefined} playback={soundboard} />
      <VoiceMicControls voice={voice} speaking={localMember?.speaking ?? false} />
      <button className="leave-call" onClick={onLeave} title="Leave voice"><Phone size={18}/></button>
    </div></div>
  </div>;
};
