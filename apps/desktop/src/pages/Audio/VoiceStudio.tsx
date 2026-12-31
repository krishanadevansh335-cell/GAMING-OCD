import { useCallback, useEffect, useState } from 'react';
import { AudioLines, Headphones, Mic, MicOff, MonitorUp, Phone, RefreshCw, Radio, Users, Video, VideoOff, Volume2, VolumeX } from 'lucide-react';
import { useVoiceControllerContext } from '../../features/voice/VoiceProvider';
import { CameraTile } from '../../features/voice/CameraTile';
import { VoiceScreenShareTile } from '../../features/voice/VoiceScreenShareTile';
import { WindowSharePicker } from '../../features/voice/WindowSharePicker';
import { SoundboardControls } from '../../features/voice/SoundboardControls';
import { PushToTalkSettings } from '../../features/voice/PushToTalkSettings';
import { VoiceMicMeter } from '../../features/voice/VoiceMicMeter';
import { ListenerAudioControls } from '../../features/voice/ListenerAudioControls';
import { defaultListenerAudio, listenerAudioKey } from '../../features/voice/listenerAudio';
import { requestOnlineVoice, type OnlineVoiceRoom } from '../../services/onlineVoice';
import { retryVoicePresence } from '../../services/voicePresenceRetry';
import { useCommunicationStore } from '../../stores/useCommunicationStore';
import { BorderBeam, ShimmerButton, SpotlightCard } from '../../components/motion';
import { SquadManager } from './SquadManager';
import './VoiceStudio.css';

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export function VoiceStudio({ onConnectAccount }: { onConnectAccount?: () => void }) {
  const { voice, playback, roomId, join, leave } = useVoiceControllerContext();
  const account = useCommunicationStore(s => s.profile);
  const [rooms, setRooms] = useState<OnlineVoiceRoom[]>([]);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    if (!account) {
      setRooms([]); setSelected(''); setError(''); setLoading(false); setRetrying(false); setRetryCount(0);
      return;
    }
    let pending = false;
    const load = (initial: boolean) => {
      if (pending || !initial && document.visibilityState !== 'visible') return;
      pending = true;
      if (initial) { setLoading(true); setRetrying(false); setRetryCount(0); }
      void retryVoicePresence(
        () => requestOnlineVoice<{ rooms: OnlineVoiceRoom[] }>(),
        controller.signal,
        () => {
          if (active) {
            setRetrying(true);
            setRetryCount(n => n + 1);
          }
        },
      ).then(result => {
        if (!active) return;
        setRooms(result.rooms);
        setSelected(previous => result.rooms.some(r => r.id === previous) ? previous : result.rooms[0]?.id ?? '');
        setError('');
        setRetrying(false);
        setRetryCount(0);
      }).catch(cause => {
        if (active && !controller.signal.aborted) {
          setError(errorText(cause));
          setRetrying(false);
          if (initial) setRooms([]);
        }
      }).finally(() => {
        pending = false;
        if (active && initial) setLoading(false);
      });
    };
    load(true);
    const timer = window.setInterval(() => load(false), 60000);
    return () => { active = false; controller.abort(); window.clearInterval(timer); };
  }, [account?.id, revision]);
  const connected = voice.status === 'connected' || voice.status === 'reconnecting';
  const currentRoom = rooms.find(room => room.id === (connected ? roomId : selected));
  const focused = voice.screenShares.find(s => s.id === voice.focusedShareId);
  const sharing = voice.screenShares.some(s => s.isLocal);
  const audioControls = (kind: 'voice' | 'stream', id: string, name: string) => {
    const key = listenerAudioKey(kind, id);
    return <ListenerAudioControls kind={kind} name={name} level={voice.listenerAudio.get(key) ?? defaultListenerAudio}
      change={value => voice.changeListenerAudio(key, value)} />;
  };
  return <section className="vs-studio" aria-label="Voice studio">
    <div className="vs-grid">
      <BorderBeam duration={11} colorFrom="#ff4d6d" colorTo="#e9bb91" opacity={connected ? 0.85 : 0.42} className="vs-stage-beam">
      <SpotlightCard as="section" className="vs-card vs-stage" spotColor="rgba(255, 118, 134, 0.16)" spotSize={340}>
        <header className="vs-card-head">
          <div className="vs-heading"><span className="vs-icon"><Radio size={19}/></span><div><h2>Voice lounge</h2><p>Squad calls and screen sharing</p></div></div>
          <div className="vs-head-badges">
            {retrying && (
              <span className="vs-status is-retrying" role="status">
                <RefreshCw size={11} className="vs-spin" />
                Retrying{retryCount > 0 ? ` (${retryCount})` : ''}…
              </span>
            )}
            <span className={'vs-status' + (connected ? ' is-live' : '')}><i/>{voice.status === 'connected' ? 'Connected' : voice.status === 'disconnected' ? 'Offline' : voice.status}</span>
          </div>
        </header>
        {!account ? <div className="vs-empty"><Headphones size={27}/><strong>Connect your Onyx account</strong><p>Sign in to access your private squad rooms.</p>
          {onConnectAccount && <ShimmerButton className="vs-primary" onClick={onConnectAccount}>Connect account</ShimmerButton>}</div> : <>
          {!connected && <div className="vs-room-picker">
            <label>Voice room<select value={selected} disabled={loading || !rooms.length || voice.status === 'connecting'} onChange={e => setSelected(e.target.value)}>
              {!rooms.length && <option value="">{loading ? 'Loading rooms…' : 'No rooms available'}</option>}
              {rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
            </select></label>
            <button className="vs-icon-button" aria-label="Refresh voice rooms" disabled={loading} onClick={refresh}><RefreshCw size={16} className={loading ? 'vs-spin' : ''}/></button>
          </div>}
          {loading && !connected ? <div className="vs-skeleton" aria-label="Loading voice rooms" aria-busy="true"><span/><span/><span/></div> :
            connected ? <div className="vs-participants">
              {!focused && voice.members.map(member => <CameraTile key={member.identity} member={member}
                feed={voice.camera.cameraFeeds.find(feed => feed.identity === member.identity)} soundEmoji={playback.emojis[member.identity]}
                audioControls={!member.isLocal ? audioControls('voice', member.identity, member.name) : undefined}/>)}
              {voice.screenShares.filter(share => !focused || share.id === focused.id).map(share =>
                <VoiceScreenShareTile key={share.id} share={share} focused={share.id === voice.focusedShareId}
                  onFocus={() => voice.focusScreenShare(focused ? null : share.id)}
                  audioControls={share.hasAudio && !share.isLocal ? audioControls('stream', share.identity, share.name) : undefined}/>)}
            </div> : <div className="vs-empty">
              <AudioLines size={27}/><strong>{currentRoom?.name ?? 'Your voice rooms'}</strong>
              <p>{currentRoom?.participants.length ? currentRoom.participants.map(p => p.name).join(' · ') : rooms.length ? 'No one is in this room yet.' : 'Create a squad to get your first voice room.'}</p>
            </div>}
          {!connected && <ShimmerButton className="vs-primary" disabled={!selected || voice.status === 'connecting' || loading}
            onClick={() => void join(selected)}><Phone size={16}/>{voice.status === 'connecting' ? 'Connecting…' : 'Join voice room'}</ShimmerButton>}
        </>}
        {(error || voice.error || voice.audioDeviceNotice || voice.camera.cameraError || voice.soundStatus || playback.error) && (
          <div className="vs-notice-row" role="status">
            <p className="vs-notice">{error || voice.error || voice.audioDeviceNotice || voice.camera.cameraError || voice.soundStatus || playback.error}</p>
            {error && account && !connected && (
              <button type="button" className="vs-retry-btn" onClick={refresh} disabled={loading}>
                <RefreshCw size={12} className={loading ? 'vs-spin' : ''} /> Retry
              </button>
            )}
          </div>
        )}
        {voice.playbackBlocked && <button className="vs-secondary" onClick={() => void voice.enableAudioPlayback()}>Enable audio playback</button>}
        {connected && <div className="vs-controls">
          <button aria-pressed={voice.muted} onClick={() => void voice.toggleMute()}>{voice.muted ? <MicOff size={16}/> : <Mic size={16}/>} {voice.muted ? 'Unmute' : 'Mute'}</button>
          <button aria-pressed={voice.deafened} onClick={voice.toggleDeafen}>{voice.deafened ? <VolumeX size={16}/> : <Volume2 size={16}/>} {voice.deafened ? 'Undeafen' : 'Deafen'}</button>
          <button aria-pressed={voice.camera.cameraOn} disabled={voice.camera.cameraPending} onClick={() => void voice.camera.toggleCamera()}>{voice.camera.cameraOn ? <VideoOff size={16}/> : <Video size={16}/>} Camera</button>
          <button aria-pressed={sharing} disabled={voice.windowShareStarting} onClick={() => void voice.toggleScreenShare()}><MonitorUp size={16}/> {sharing ? 'Stop share' : 'Share screen'}</button>
          <SoundboardControls room={voice.status === 'connected' ? roomId ?? undefined : undefined} playback={playback}/>
          <button className="vs-leave" onClick={() => void leave()}><Phone size={16}/> Leave</button>
        </div>}
        {voice.windowPickerOpen && connected && <WindowSharePicker close={() => voice.setWindowPickerOpen(false)}
          share={(hwnd, sound) => void voice.shareWindow(hwnd, sound)}
          shareScreen={() => { voice.setWindowPickerOpen(false); void voice.toggleScreenShare(true); }}/>}
      </SpotlightCard>
      </BorderBeam>
      <SpotlightCard as="section" className="vs-card vs-side" spotColor="rgba(167, 139, 250, 0.16)" spotSize={280}>
        <div className="vs-heading"><span className="vs-icon is-violet"><Users size={18}/></span><div><h2>Squads</h2><p>Rooms and access</p></div></div>
        {account ? <SquadManager onChanged={refresh}/> : <p className="vs-muted">Sign in to manage squads.</p>}
      </SpotlightCard>
      <SpotlightCard as="section" className="vs-card vs-settings" spotColor="rgba(255, 209, 102, 0.14)" spotSize={260}>
        <div className="vs-heading"><span className="vs-icon is-gold"><Mic size={18}/></span><div><h2>Voice settings</h2><p>Input and call preferences</p></div></div>
        <PushToTalkSettings settings={voice.talkSettings} changeSettings={voice.changeTalkSettings} setSetupOpen={voice.setTalkSetup}/>
        <label className="vs-check"><input type="checkbox" checked={voice.noiseSuppression} disabled={!voice.noiseSuppressionSupported || voice.noiseSuppressionPending}
          onChange={e => void voice.setNoiseSuppression(e.target.checked)}/> Noise suppression</label>
        {!voice.noiseSuppressionSupported && <small className="vs-muted">Unavailable for this input.</small>}
        {voice.noiseSuppressionError && <p role="status" className="vs-notice">{voice.noiseSuppressionError}</p>}
        <label>Voice sensitivity<select value={voice.sensitivity.mode} onChange={e => voice.changeSensitivity(e.target.value as 'continuous' | 'manual' | 'automatic', voice.sensitivity.db)}>
          <option value="continuous">Continuous</option><option value="automatic">Automatic</option><option value="manual">Manual</option>
        </select></label>
        {voice.sensitivity.mode === 'manual' && <label>Threshold · {voice.sensitivity.db} dB<input type="range" min={-60} max={-20} value={voice.sensitivity.db}
          onChange={e => voice.changeSensitivity('manual', Number(e.target.value))}/></label>}
        <VoiceMicMeter enabled={connected} speaking={voice.members.some(m => m.isLocal && m.speaking)} getActiveMicrophone={voice.getActiveMicrophone}/>
      </SpotlightCard>
      <SpotlightCard as="section" className="vs-card vs-settings" spotColor="rgba(76, 201, 240, 0.14)" spotSize={260}>
        <div className="vs-heading"><span className="vs-icon is-cyan"><Video size={18}/></span><div><h2>Video &amp; sharing</h2><p>Capture preferences</p></div></div>
        <label>Camera<select value={voice.camera.deviceId} disabled={voice.camera.cameraOn || voice.camera.cameraPending}
          onFocus={() => void voice.camera.refreshDevices()} onChange={e => voice.camera.setDeviceId(e.target.value)}>
          <option value="">System default</option>{voice.camera.cameras.filter(d => d.deviceId && d.deviceId !== 'default').map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'Camera ' + (i + 1)}</option>)}
        </select></label>
        <label>Camera quality<select value={voice.camera.quality} disabled={voice.camera.cameraOn} onChange={e => voice.camera.setQuality(e.target.value === '360p' ? '360p' : '720p')}>
          <option value="360p">360p</option><option value="720p">720p</option></select></label>
        <label className="vs-check"><input type="checkbox" checked={voice.fullHdCapture} onChange={e => voice.setFullHdCapture(e.target.checked)}/> Full HD screen capture</label>
        <label>Screen content<select value={voice.screenContentHint} onChange={e => voice.setScreenContentHint(e.target.value === 'detail' ? 'detail' : 'motion')}>
          <option value="motion">Games and motion</option><option value="detail">Text and desktop</option></select></label>
      </SpotlightCard>
    </div>
  </section>;
}
