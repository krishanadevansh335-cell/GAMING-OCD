import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { createLocalAudioTrack, LocalAudioTrack, Participant, RemoteTrackPublication, Room, RoomEvent, ScreenSharePresets, Track, VideoPreset, VideoQuality } from 'livekit-client';
import { readAudioPreferences, saveAudioPreferences } from '../../services/audioPreferences';
import { runLoopbackPoc } from './loopbackPoc';
import { createSharedBufferTrack, nativeWindowSharing, readWindowVideoStats, startWindowVideo, stopWindowVideo } from './windowVideoCapture';
import { effectiveMicEnabled, nextDeafenState, VoiceConnectionStatus } from './voiceState';
import { readTalkSettings, saveTalkSettings, supportsPushToTalk, type TalkSettings } from './pushToTalk';
import { applyListenerAudioLevel, defaultListenerAudio, listenerAudioKey, type ListenerAudioLevel } from './listenerAudio';
import { onlineVoice, requestOnlineVoice } from '../../services/onlineVoice';
import { VoiceGate, type SensitivityMode } from './voiceSensitivity';
import { useRoomCamera } from './useRoomCamera';
import { useMicrophoneProcessing } from './useMicrophoneProcessing';

let nextTalkWatch = 0;
const screenPreview = new VideoPreset(640, 360, 650_000, 30, 'medium');

export interface VoiceMember {
  identity: string;
  name: string;
  isLocal: boolean;
  speaking: boolean;
  muted: boolean;
  deafened: boolean;
}

export interface VoiceScreenShare {
  id: string;
  identity: string;
  name: string;
  isLocal: boolean;
  hasAudio: boolean;
  track: Track | null;
  publication: RemoteTrackPublication | null;
}

interface TokenResponse { serverUrl: string; token: string; identity: string; screenShareAudioPoc?: string }

interface FocusBehaviorCaptureController {
  setFocusBehavior(behavior: 'no-focus-change'): void;
}

interface CaptureControllerConstructor {
  new (): FocusBehaviorCaptureController;
}

function createScreenShareController(): FocusBehaviorCaptureController | undefined {
  const CaptureControllerCtor = (
    window as Window & { CaptureController?: CaptureControllerConstructor }
  ).CaptureController;

  if (!CaptureControllerCtor) return undefined;

  try {
    const controller = new CaptureControllerCtor();
    if (typeof controller.setFocusBehavior !== 'function') return undefined;

    controller.setFocusBehavior('no-focus-change');
    return controller;
  } catch {
    return undefined;
  }
}

function messageFor(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/permission|notallowed|denied/i.test(text)) return isTauri()
    ? 'Microphone permission denied. Enable microphone access for desktop apps in Windows privacy settings, then unmute to retry.'
    : 'Microphone permission denied. Allow microphone access for 127.0.0.1 in your browser site settings, then unmute to retry.';
  if (/notfound|not found|no device|device.*not available/i.test(text)) return 'No microphone was found. Connect a microphone and try again.';
  if (/fetch|network|failed to fetch|econnrefused/i.test(text)) return 'Token service is unavailable. Start the local voice token service and try again.';
  if (/websocket|timeout|could not connect|connection/i.test(text)) return 'LiveKit server is unavailable. Start the local LiveKit server and try again.';
  return text;
}

function participantMember(participant: Participant, local: boolean, speakers: Set<string>, localDeafened = false, localMuted = false): VoiceMember {
  const displayName = participant.name || participant.identity;
  const deafened = local ? localDeafened : participant.attributes['gcc.deafened'] === 'true';
  const explicitMute = participant.attributes['gcc.muted'];
  return {
    identity: participant.identity,
    name: `${displayName} · ${participant.identity.slice(-4)}`,
    isLocal: local,
    speaking: speakers.has(participant.identity),
    muted: local ? localMuted : explicitMute !== undefined ? explicitMute === 'true' : !deafened && !participant.isMicrophoneEnabled,
    deafened,
  };
}

function microphoneOptions() {
  const { input, noiseSuppression } = readAudioPreferences();
  return { noiseSuppression, ...(input ? { deviceId: { exact: input } } : {}) };
}

const audioDeviceKinds = { input: 'audioinput', output: 'audiooutput' } as const;
type AudioDeviceChoice = keyof typeof audioDeviceKinds;
type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

function deviceMissing(error: unknown) {
  return error instanceof DOMException && ['NotFoundError', 'OverconstrainedError'].includes(error.name);
}

async function applyMicNoiseSuppression(track: LocalAudioTrack, enabled: boolean) {
  const mediaTrack = track.mediaStreamTrack;
  if (mediaTrack.readyState !== 'live' || mediaTrack.getSettings().noiseSuppression === enabled) return;
  await track.applyConstraints({ ...mediaTrack.getConstraints(), noiseSuppression: enabled });
  const applied = track.mediaStreamTrack.getSettings().noiseSuppression;
  if (applied !== undefined && applied !== enabled) throw new Error('The microphone did not accept the requested setting.');
}

export function useVoiceRoom() {
  const soundCapture = useRef<AbortController | null>(null);
  const windowShare = useRef<AbortController | null>(null);
  const [windowShareStarting, setWindowShareStarting] = useState(false);
  const [sharePerformance, setSharePerformance] = useState('');
  const [windowPickerOpen, setWindowPickerOpen] = useState(false);
  const pocGrant = useRef(false);
  const [soundStatus, setSoundStatus] = useState('');
  const stopSoundPoc = useCallback(() => soundCapture.current?.abort(), []);
  const stopWindowShare = useCallback(() => {
    windowShare.current?.abort();
    stopSoundPoc();
    setWindowPickerOpen(false);
  }, [stopSoundPoc]);
  const roomRef = useRef<Room | null>(null);
  const onlineRoomRef = useRef<string | null>(null);
  const joiningRef = useRef(false);
  const generationRef = useRef(0);
  const microphoneRef = useRef<LocalAudioTrack | null>(null);
  const [audioDevices, setAudioDevices] = useState(() => {
    const { input, output } = readAudioPreferences();
    return { input, output };
  });
  const [audioDeviceNotice, setAudioDeviceNotice] = useState('');
  const audioDeviceQueues = useRef({ input: Promise.resolve(), output: Promise.resolve() });
  const outputSelectionSupported = typeof HTMLAudioElement !== 'undefined' && 'setSinkId' in HTMLAudioElement.prototype;
  const rememberDevice = useCallback((kind: AudioDeviceChoice, id: string) => {
    saveAudioPreferences({ [kind]: id });
    setAudioDevices(current => ({ ...current, [kind]: id }));
  }, []);
  const changeAudioDevice = useCallback((kind: AudioDeviceChoice, id: string, missingId?: string) => {
    const name = kind === 'input' ? 'microphone' : 'speaker';
    const apply = async (idToApply: string) => {
      if (kind === 'input') {
        const room = roomRef.current;
        const published = room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
        const microphone = published ?? microphoneRef.current;
        if (microphone) {
          const selected = await microphone.setDeviceId({ exact: idToApply || 'default' });
          if (!selected && idToApply) throw new Error('The selected microphone is unavailable.');
        }
      } else if (outputSelectionSupported) {
        const elements = Array.from(attachedRef.current.values()).flat();
        const results = await Promise.allSettled(elements.map(element => (element as SinkAudio).setSinkId!(idToApply)));
        const failure = results.find(result => result.status === 'rejected');
        if (failure) throw failure.reason;
      }
    };
    const operation = audioDeviceQueues.current[kind].then(async () => {
      if (missingId !== undefined && readAudioPreferences()[kind] !== missingId) return;
      rememberDevice(kind, id);
      setAudioDeviceNotice(missingId ? `The selected ${name} was disconnected. Using System default.` : '');
      try {
        await apply(id);
      } catch {
        if (id) {
          rememberDevice(kind, '');
          try {
            await apply('');
            setAudioDeviceNotice(`Could not use the selected ${name}. Using System default.`);
            return;
          } catch { /* Report the default failure below. */ }
        }
        setAudioDeviceNotice(`Could not switch to the system default ${name}.`);
      }
    });
    audioDeviceQueues.current[kind] = operation.catch(() => {});
    return operation;
  }, [outputSelectionSupported, rememberDevice]);
  const reconcileAudioDevices = useCallback(async (devices: MediaDeviceInfo[], deviceChanged = false) => {
    const prefs = readAudioPreferences();
    await Promise.all((['input', 'output'] as const).map(async kind => {
      const id = prefs[kind];
      if (!id || id === 'default') return;
      const available = devices.filter(device => device.kind === audioDeviceKinds[kind]);
      if (available.some(device => device.deviceId === id || !device.deviceId)) return;
      // Before permission is granted enumeration can omit entire device kinds.
      if (!available.length && !deviceChanged) return;
      await changeAudioDevice(kind, '', id);
    }));
  }, [changeAudioDevice]);
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media) return;
    let active = true;
    const refresh = (deviceChanged: boolean) => {
      void media.enumerateDevices().then(devices => {
        if (active) void reconcileAudioDevices(devices, deviceChanged);
      }).catch(() => {});
    };
    const onDeviceChange = () => refresh(true);
    refresh(false);
    media.addEventListener('devicechange', onDeviceChange);
    return () => { active = false; media.removeEventListener('devicechange', onDeviceChange); };
  }, [reconcileAudioDevices]);
  const [sensitivity, setSensitivityState] = useState(() => {
    const prefs = readAudioPreferences();
    return { mode: prefs.sensitivityMode, db: prefs.sensitivityDb };
  });
  const [gateMeter, setGateMeter] = useState({ level: -90, threshold: -45, open: false, unavailable: false });
  const gateOpenRef = useRef(false);
  const sensitivityRef = useRef(sensitivity);
  const changeSensitivity = useCallback((mode: SensitivityMode, db: number) => {
    const value = { mode, db: Math.max(-60, Math.min(-20, Number.isFinite(db) ? db : -45)) };
    sensitivityRef.current = value;
    saveAudioPreferences({ sensitivityMode: mode, sensitivityDb: value.db });
    setSensitivityState(value);
  }, []);
  const [noiseSuppression, setNoiseSuppressionPreference] = useState(() => readAudioPreferences().noiseSuppression);
  const [noiseSuppressionPending, setNoiseSuppressionPending] = useState(false);
  const [noiseSuppressionError, setNoiseSuppressionError] = useState('');
  const noiseSuppressionSupported = navigator.mediaDevices?.getSupportedConstraints?.().noiseSuppression === true;
  const getActiveMicrophone = useCallback(() => {
    const publication = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Microphone);
    const microphone = publication?.track;
    if (!(microphone instanceof LocalAudioTrack) || microphone.isMuted) return null;
    const track = microphone.mediaStreamTrack;
    return track.readyState === 'live' && track.enabled && !track.muted ? track : null;
  }, []);
  const setNoiseSuppression = useCallback(async (enabled: boolean) => {
    if (!noiseSuppressionSupported) return;
    saveAudioPreferences({ noiseSuppression: enabled });
    setNoiseSuppressionPreference(enabled);
    setNoiseSuppressionError('');
    const publication = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Microphone);
    const microphone = publication?.track ?? microphoneRef.current;
    if (!(microphone instanceof LocalAudioTrack)) return;
    setNoiseSuppressionPending(true);
    try {
      await applyMicNoiseSuppression(microphone, enabled);
    } catch {
      setNoiseSuppressionError('The preference was saved, but the current mic could not apply it. Try rejoining the call.');
    } finally {
      setNoiseSuppressionPending(false);
    }
  }, [noiseSuppressionSupported]);
  const attachedRef = useRef<Map<string, HTMLAudioElement[]>>(new Map());
  const listenerAudioRef = useRef(new Map<string, ListenerAudioLevel>());
  const [listenerAudio, setListenerAudio] = useState(listenerAudioRef.current);
  const shareSyncTimerRef = useRef<number | null>(null);
  const requestedScreenShareSidsRef = useRef<Set<string>>(new Set());
  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const [status, setStatus] = useState<VoiceConnectionStatus>('disconnected');
  const [members, setMembers] = useState<VoiceMember[]>([]);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const applyListenerAudio = useCallback((element: HTMLAudioElement) => {
    const key = element.dataset.listenerAudio;
    const level = (key && listenerAudioRef.current.get(key)) || defaultListenerAudio;
    applyListenerAudioLevel(element, level, deafenedRef.current);
  }, []);
  const changeListenerAudio = useCallback((key: string, change: Partial<ListenerAudioLevel>) => {
    const next = new Map(listenerAudioRef.current);
    const existing = next.get(key) ?? defaultListenerAudio;
    next.set(key, {
      volume: change.volume === undefined || !Number.isFinite(change.volume)
        ? existing.volume : Math.max(0, Math.min(100, change.volume)),
      muted: change.muted ?? existing.muted,
    });
    listenerAudioRef.current = next;
    setListenerAudio(next);
    for (const elements of attachedRef.current.values()) {
      for (const element of elements) {
        if (element.dataset.listenerAudio === key) applyListenerAudio(element);
      }
    }
  }, [applyListenerAudio]);
  const [talkSettings, setTalkSettings] = useState(readTalkSettings);
  const talkSettingsRef = useRef(talkSettings);
  const heldRef = useRef(false);
  const [talkHeld, setTalkHeld] = useState(false);
  const [talkSetupOpen, setTalkSetupOpen] = useState(false);
  const talkSetupRef = useRef(false);
  const micQueue = useRef(Promise.resolve());
  const canTransmit = useCallback(() => effectiveMicEnabled(mutedRef.current, deafenedRef.current)
    && (talkSettingsRef.current.mode === 'activity' || (heldRef.current && !talkSetupRef.current)), []);
  const closeTalkGate = useCallback(() => {
    heldRef.current = false;
    setTalkHeld(false);
    if (talkSettingsRef.current.mode === 'push-to-talk') {
      const track = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Microphone)?.track;
      if (track) track.mediaStreamTrack.enabled = false;
    }
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [screenShares, setScreenShares] = useState<VoiceScreenShare[]>([]);
  const [fullHdCapture, setFullHdCapture] = useState(false);
  const [screenContentHint, setScreenContentHint] = useState<'motion' | 'detail'>('motion');
  const [focusedShareId, setFocusedShareId] = useState<string | null>(null);

  const syncMembers = useCallback((room: Room, speakers = new Set(room.activeSpeakers.map(p => p.identity))) => {
    setMembers([
      participantMember(room.localParticipant, true, speakers, deafenedRef.current, mutedRef.current),
      ...Array.from(room.remoteParticipants.values(), participant => participantMember(participant, false, speakers)),
    ]);
  }, []);

  const removeTrackElements = useCallback((track: Track) => {
    for (const element of track.detach()) element.remove();
    for (const [sid, elements] of attachedRef.current) {
      const remaining = elements.filter(element => element.isConnected);
      if (remaining.length) attachedRef.current.set(sid, remaining);
      else attachedRef.current.delete(sid);
    }
  }, []);

  const syncScreenShares = useCallback((room: Room) => {
    const shares: VoiceScreenShare[] = [];
    const collect = (participant: Participant, local: boolean) => {
      const hasAudio = !!participant.getTrackPublication(Track.Source.ScreenShareAudio);
      for (const publication of participant.videoTrackPublications.values()) {
        if (publication.source !== Track.Source.ScreenShare) continue;
        const remotePublication = local ? null : publication as RemoteTrackPublication;
        if (remotePublication && !requestedScreenShareSidsRef.current.has(remotePublication.trackSid)) {
          requestedScreenShareSidsRef.current.add(remotePublication.trackSid);
          remotePublication.setSubscribed(true);
          remotePublication.setVideoQuality(VideoQuality.LOW);
        }
        shares.push({ id: publication.trackSid || `${participant.identity}-screen`, identity: participant.identity, name: participant.name || participant.identity, isLocal: local, hasAudio, track: publication.track ?? null, publication: remotePublication });
      }
    };
    collect(room.localParticipant, true);
    for (const participant of room.remoteParticipants.values()) collect(participant, false);
    setScreenShares(current => {
      const unchanged = current.length === shares.length && current.every((share, index) => {
        const next = shares[index];
        return share.id === next.id && share.name === next.name && share.hasAudio === next.hasAudio && share.track === next.track && share.publication === next.publication;
      });
      return unchanged ? current : shares;
    });
    setFocusedShareId(current => current && shares.some(share => share.id === current) ? current : null);
  }, []);

  const cleanup = useCallback(async () => {
    onlineRoomRef.current = null;
    closeTalkGate();
    stopWindowShare();
    pocGrant.current = false;
    generationRef.current += 1;
    if (shareSyncTimerRef.current !== null) {
      window.clearInterval(shareSyncTimerRef.current);
      shareSyncTimerRef.current = null;
    }
    requestedScreenShareSidsRef.current.clear();
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      room.removeAllListeners();
      await room.disconnect(true);
    }
    microphoneRef.current?.stop();
    microphoneRef.current = null;
    for (const elements of attachedRef.current.values()) for (const element of elements) element.remove();
    attachedRef.current.clear();
    setMembers([]);
    setScreenShares([]);
    setFocusedShareId(null);
    setStatus('disconnected');
    setPlaybackBlocked(false);
    joiningRef.current = false;
  }, [closeTalkGate, stopWindowShare]);

  const join = useCallback(async (roomName: string) => {
    if (joiningRef.current || roomRef.current) return;
    joiningRef.current = true;
    const generation = ++generationRef.current;
    setError(null);
    setStatus('connecting');
    let microphone: LocalAudioTrack | null = null;
    try {
      // Request the microphone from the Join click. Permission denial should
      // leave the user in the room in listen-only mode instead of blocking join.
      if (import.meta.env.DEV && import.meta.env.VITE_SCREEN_SHARE_AUDIO_POC === '1') {
        mutedRef.current = true;
        setMuted(true);
      } else {
        try {
          const requestedInput = readAudioPreferences().input;
          try {
            microphone = await createLocalAudioTrack(microphoneOptions());
          } catch (cause) {
            if (!requestedInput || !deviceMissing(cause)) throw cause;
            await changeAudioDevice('input', '', requestedInput);
            microphone = await createLocalAudioTrack(microphoneOptions());
          }
          microphoneRef.current = microphone;
          const currentInput = readAudioPreferences().input;
          if (requestedInput !== currentInput) await changeAudioDevice('input', currentInput);
        } catch (cause) {
          mutedRef.current = true;
          setMuted(true);
          setError(messageFor(cause));
        }
      }
      if (generation !== generationRef.current) { microphone?.stop(); return; }
      let credentials: TokenResponse;
      if (onlineVoice) {
        credentials = await requestOnlineVoice<TokenResponse>(roomName);
      } else {
        const response = await fetch(import.meta.env.VITE_VOICE_TOKEN_URL || 'http://127.0.0.1:8787/token', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ roomName, participantName: 'GCC Player' }),
        });
        if (!response.ok) {
          const body = await response.json().catch(() => ({})) as { error?: string };
          throw new Error(body.error || `Token service returned ${response.status}.`);
        }
        credentials = await response.json() as TokenResponse;
      }
      const { serverUrl, token, screenShareAudioPoc } = credentials;
      if (generation !== generationRef.current) return;
      if (onlineVoice) onlineRoomRef.current = roomName;
      pocGrant.current = onlineVoice || screenShareAudioPoc === 'NEEL';
      // Screen-share layers are selected explicitly by the tile and focus controls.
      // WebView2's automatic element-size cap can otherwise prevent Full HD playback.
      const room = new Room({ adaptiveStream: false, dynacast: true });
      roomRef.current = room;
      room.on(RoomEvent.Reconnecting, () => {
        closeTalkGate();
        setStatus('reconnecting');
      });
      room.on(RoomEvent.Reconnected, () => { setStatus('connected'); syncMembers(room); syncScreenShares(room); });
      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current === room) closeTalkGate();
        if (roomRef.current === room) stopWindowShare();
        if (shareSyncTimerRef.current !== null) {
          window.clearInterval(shareSyncTimerRef.current);
          shareSyncTimerRef.current = null;
        }
        requestedScreenShareSidsRef.current.clear();
        if (roomRef.current === room) roomRef.current = null;
        microphoneRef.current?.stop();
        microphoneRef.current = null;
        for (const elements of attachedRef.current.values()) for (const element of elements) element.remove();
        attachedRef.current.clear();
        setStatus('disconnected'); setMembers([]); setScreenShares([]); setFocusedShareId(null); joiningRef.current = false;
      });
      room.on(RoomEvent.ParticipantConnected, () => { syncMembers(room); syncScreenShares(room); });
      room.on(RoomEvent.ParticipantDisconnected, () => { syncMembers(room); syncScreenShares(room); });
      room.on(RoomEvent.ParticipantNameChanged, () => syncMembers(room));
      room.on(RoomEvent.ParticipantAttributesChanged, () => syncMembers(room));
      room.on(RoomEvent.TrackMuted, () => syncMembers(room));
      room.on(RoomEvent.TrackUnmuted, () => syncMembers(room));
      room.on(RoomEvent.LocalTrackPublished, publication => {
        if (publication.source === Track.Source.Microphone && publication.track instanceof LocalAudioTrack
          && noiseSuppressionSupported) {
          void applyMicNoiseSuppression(publication.track, readAudioPreferences().noiseSuppression).catch(() => {
            if (roomRef.current === room) setNoiseSuppressionError('The current mic could not apply the saved noise suppression setting.');
          });
        }
        syncScreenShares(room);
      });
      room.on(RoomEvent.LocalTrackUnpublished, publication => {
        if (publication.source === Track.Source.ScreenShare) {
          if (roomRef.current === room) stopSoundPoc();
          syncScreenShares(room);
          setFocusedShareId(null);
        }
      });
      room.on(RoomEvent.TrackPublished, publication => {
        if (publication.source === Track.Source.ScreenShare) {
          void (publication as RemoteTrackPublication).setVideoQuality(VideoQuality.LOW);
        }
        if (publication.source === Track.Source.ScreenShare || publication.source === Track.Source.ScreenShareAudio) syncScreenShares(room);
        syncMembers(room);
      });
      room.on(RoomEvent.TrackUnpublished, publication => {
        if (publication.source === Track.Source.ScreenShare || publication.source === Track.Source.ScreenShareAudio) syncScreenShares(room);
        syncMembers(room);
      });
      room.on(RoomEvent.ActiveSpeakersChanged, speakers => syncMembers(room, new Set(speakers.map(p => p.identity))));
      room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
        if (publication.source === Track.Source.ScreenShare) {
          syncScreenShares(room);
          return;
        }
        if (track.kind !== Track.Kind.Audio) return;
        const element = track.attach();
        element.autoplay = true;
        const channel = publication.source === Track.Source.ScreenShareAudio ? 'stream'
          : publication.source === Track.Source.Microphone ? 'voice' : null;
        if (channel) element.dataset.listenerAudio = listenerAudioKey(channel, participant.identity);
        applyListenerAudio(element);
        element.dataset.voiceTrack = publication.trackSid;
        document.body.appendChild(element);
        attachedRef.current.set(publication.trackSid, [...(attachedRef.current.get(publication.trackSid) ?? []), element]);
        if (channel === 'stream') syncScreenShares(room);
        const routing = audioDeviceQueues.current.output.then(async () => {
          if (!element.isConnected) return;
          const { output } = readAudioPreferences();
          const sink = element as SinkAudio;
          if (output && sink.setSinkId) {
            try {
              await sink.setSinkId(output);
            } catch {
              return output;
            }
          }
        });
        audioDeviceQueues.current.output = routing.then(() => {}, () => {});
        const playback = routing.then(async failedOutput => {
          if (failedOutput) await changeAudioDevice('output', '', failedOutput);
          if (element.isConnected) await element.play();
        });
        void playback.then(() => setPlaybackBlocked(false)).catch(() => setPlaybackBlocked(true));
      });
      room.on(RoomEvent.TrackUnsubscribed, (track, publication) => { removeTrackElements(track); if (publication.source === Track.Source.ScreenShare) syncScreenShares(room); });
      await room.connect(serverUrl, token);
      if (generation !== generationRef.current) { await room.disconnect(true); return; }
      setStatus('connected');
      syncMembers(room);
      syncScreenShares(room);
      if (shareSyncTimerRef.current !== null) window.clearInterval(shareSyncTimerRef.current);
      // Reconcile for the full call. Some WebView clients can miss or process a
      // TrackPublished event before the publication is present in the participant
      // map, so the next pass must still discover and subscribe to the share.
      shareSyncTimerRef.current = window.setInterval(() => {
        if (roomRef.current !== room || room.state !== 'connected') {
          if (shareSyncTimerRef.current !== null) window.clearInterval(shareSyncTimerRef.current);
          shareSyncTimerRef.current = null;
          return;
        }
        syncScreenShares(room);
      }, 1000);
      if (microphone) {
        try {
          if (!canTransmit()) await microphone.mute();
          const gated = talkSettingsRef.current.mode === 'activity' && sensitivityRef.current.mode !== 'continuous';
          if (gated) microphone.mediaStreamTrack.enabled = false;
          await room.localParticipant.publishTrack(microphone);
          if (!canTransmit()) await microphone.mute();
          else if (gated) microphone.mediaStreamTrack.enabled = false;
        } catch (cause) {
          microphone.stop();
          microphoneRef.current = null;
          mutedRef.current = true;
          setMuted(true);
          setError(messageFor(cause));
        }
      }
      syncMembers(room);
    } catch (cause) {
      await cleanup();
      setError(messageFor(cause));
    } finally {
      if (generation === generationRef.current) joiningRef.current = false;
    }
  }, [applyListenerAudio, canTransmit, changeAudioDevice, cleanup, closeTalkGate, noiseSuppressionSupported, removeTrackElements, stopSoundPoc, stopWindowShare, syncMembers, syncScreenShares]);

  const startSoundPoc = useCallback(async (handle: number) => {
    const room = roomRef.current;
    if (!room || room.state !== 'connected' || soundCapture.current) return;
    if (!pocGrant.current) {
      setSoundStatus('App sound is unavailable with the current voice token.');
      return;
    }
    if (!room.localParticipant.getTrackPublication(Track.Source.ScreenShare)) return;
    const capture = new AbortController();
    soundCapture.current = capture;
    setSoundStatus('');
    try {
      await runLoopbackPoc(room, handle, capture.signal, message => {
        if (import.meta.env.DEV && import.meta.env.VITE_SCREEN_SHARE_AUDIO_POC === '1') setSoundStatus(message);
      });
    } catch (error) {
      if (!capture.signal.aborted) setSoundStatus(`App audio unavailable. Video can continue. ${String(error)}`);
    } finally {
      if (capture.signal.aborted) setSoundStatus('');
      soundCapture.current = null;
    }
  }, []);

  const shareWindow = useCallback(async (hwnd: number, withSound: boolean) => {
    const room = roomRef.current;
    if (!nativeWindowSharing || !room || room.state !== 'connected' || windowShare.current
      || room.localParticipant.getTrackPublication(Track.Source.ScreenShare)) return;
    const session = new AbortController();
    windowShare.current = session;
    setWindowShareStarting(true);
    setWindowPickerOpen(false);
    setSoundStatus('');
    setError(null);
    let source: ReturnType<typeof createSharedBufferTrack> | undefined;
    let published = false;
    let timer: number | undefined;
    try {
      source = createSharedBufferTrack();
      source.track.contentHint = screenContentHint;
      await startWindowVideo(hwnd, fullHdCapture);
      session.signal.throwIfAborted();
      await source.ready;
      session.signal.throwIfAborted();
      const publication = await room.localParticipant.publishTrack(source.track, {
        source: Track.Source.ScreenShare, simulcast: true,
        screenShareEncoding: (fullHdCapture ? ScreenSharePresets.h1080fps30 : ScreenSharePresets.h720fps30).encoding,
        screenShareSimulcastLayers: fullHdCapture ? [screenPreview, ScreenSharePresets.h720fps30] : [screenPreview],
      });
      published = true;
      session.signal.throwIfAborted();
      syncScreenShares(room);
      setWindowShareStarting(false);
      if (withSound) void startSoundPoc(hwnd);
      await new Promise<void>(resolve => {
        session.signal.addEventListener('abort', () => resolve(), { once: true });
        let previous: { time: number; native: number; bridge: number; encoded: Map<string, number> } | undefined;
        const check = async () => {
          if (session.signal.aborted) return;
          const native = await readWindowVideoStats().catch(() => null);
          if (session.signal.aborted) return;
          if (!native?.active) { session.abort(); return; }
          const bridge = source!.stats();
          const rtc = await publication.track?.getRTCStatsReport().catch(() => undefined);
          if (session.signal.aborted) return;
          const time = performance.now();
          const encoded = new Map<string, number>();
          const layers: string[] = [];
          const rate = (count: number, before: number) => Math.round((count - before) * 1000 / (time - previous!.time));
          rtc?.forEach(report => {
            if (report.type !== 'outbound-rtp' || typeof report.framesEncoded !== 'number') return;
            const key = String(report.id);
            encoded.set(key, report.framesEncoded);
            const before = previous?.encoded.get(key);
            if (before !== undefined && report.frameHeight && report.framesEncoded > before) {
              const limit = report.qualityLimitationReason;
              layers.push(`${report.frameHeight}p ${rate(report.framesEncoded, before)} FPS${limit && limit !== 'none' ? ` (${limit})` : ''}`);
            }
          });
          if (previous) {
            setSharePerformance(`Capture ${rate(native.frames, previous.native)} FPS · Bridge ${rate(bridge.accepted, previous.bridge)} FPS`
              + ` · Resize ${native.resizeWallMsPerFrame.toFixed(1)} ms · Bridge drops ${bridge.backpressureDrops + bridge.overwritten}`
              + (layers.length ? ` · Encoded ${layers.join(' / ')}` : ''));
          }
          previous = { time, native: native.frames, bridge: bridge.accepted, encoded };
          timer = window.setTimeout(() => void check(), 1000);
        };
        void check();
      });
    } catch (cause) {
      if (!session.signal.aborted) setError(`Could not share that window. ${String(cause)}`);
    } finally {
      window.clearTimeout(timer);
      setSharePerformance('');
      stopSoundPoc();
      await stopWindowVideo().catch(() => {});
      if (published && source) await room.localParticipant.unpublishTrack(source.track, true).catch(() => {});
      await source?.stop();
      windowShare.current = null;
      setWindowShareStarting(false);
      if (roomRef.current === room) syncScreenShares(room);
    }
  }, [startSoundPoc, stopSoundPoc, syncScreenShares, fullHdCapture, screenContentHint]);

  const toggleScreenShare = useCallback(async (useSystemPicker = false) => {
    const room = roomRef.current;
    if (!room || room.state !== 'connected') return;
    if (windowShare.current) { stopWindowShare(); return; }
    const currentlySharing = Boolean(room.localParticipant.getTrackPublication(Track.Source.ScreenShare));
    if (!currentlySharing && nativeWindowSharing && !useSystemPicker) {
      setWindowPickerOpen(true);
      return;
    }
    try {
      if (currentlySharing) await room.localParticipant.setScreenShareEnabled(false);
      else {
        const controller = createScreenShareController();
        await room.localParticipant.setScreenShareEnabled(true, {
          audio: false,
          video: { displaySurface: 'monitor' },
          resolution: (fullHdCapture ? ScreenSharePresets.h1080fps30 : ScreenSharePresets.h720fps30).resolution,
          systemAudio: 'exclude',
          selfBrowserSurface: 'exclude',
          contentHint: screenContentHint,
          ...(controller ? { controller } : {}),
        }, {
          source: Track.Source.ScreenShare,
          simulcast: true,
          screenShareEncoding: (fullHdCapture ? ScreenSharePresets.h1080fps30 : ScreenSharePresets.h720fps30).encoding,
          screenShareSimulcastLayers: fullHdCapture ? [screenPreview, ScreenSharePresets.h720fps30] : [screenPreview],
        });
        // Some WebView2 versions do not honor CaptureController focus behavior.
        // Restore the app after the picker resolves so the selected source stays behind it.
        try { await getCurrentWindow().setFocus(); } catch { /* Browser fallback or denied window permission. */ }
      }
      syncScreenShares(room);
    } catch (cause) {
      const errorName = cause instanceof Error ? cause.name : '';
      if (errorName === 'AbortError' || errorName === 'NotAllowedError') return;
      setError(messageFor(cause));
    }
  }, [stopWindowShare, syncScreenShares, fullHdCapture, screenContentHint]);

  const focusScreenShare = useCallback((id: string | null) => {
    setFocusedShareId(id);
    const room = roomRef.current;
    if (!room) return;
    for (const share of screenShares) {
      if (share.publication) void share.publication.setVideoQuality(share.id === id ? VideoQuality.HIGH : VideoQuality.LOW);
    }
  }, [screenShares]);

  const setCallMicrophoneEnabled = useCallback(async (room: Room, enabled: boolean) => {
    const requestedInput = readAudioPreferences().input;
    try {
      await room.localParticipant.setMicrophoneEnabled(enabled, microphoneOptions());
    } catch (cause) {
      if (!enabled || !requestedInput || !deviceMissing(cause)) throw cause;
      await changeAudioDevice('input', '', requestedInput);
      if (roomRef.current === room && canTransmit()) {
        await room.localParticipant.setMicrophoneEnabled(true, microphoneOptions());
      }
    }
  }, [canTransmit, changeAudioDevice]);

  const syncCallMicrophone = useCallback((room: Room) => {
    const mic = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
    if (mic && !canTransmit()) mic.mediaStreamTrack.enabled = false;
    const work = micQueue.current.then(async () => {
      if (roomRef.current !== room || room.state !== 'connected' || joiningRef.current) return;
      let track = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
      if (!track && canTransmit() && talkSettingsRef.current.mode === 'push-to-talk') {
        track = await createLocalAudioTrack(microphoneOptions());
        try {
          await track.mute();
          if (roomRef.current !== room || room.state !== 'connected') { track.stop(); return; }
          await room.localParticipant.publishTrack(track);
        } catch (cause) {
          track.stop();
          throw cause;
        }
      }
      await setCallMicrophoneEnabled(room, canTransmit());
      const active = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
      if (active && roomRef.current === room && room.state === 'connected') {
        const transmit = canTransmit();
        active.mediaStreamTrack.enabled = transmit && !active.isMuted && (talkSettingsRef.current.mode !== 'activity' || sensitivityRef.current.mode === 'continuous' || gateOpenRef.current);
        if (!transmit && !active.isMuted) await active.mute();
      }
      if (roomRef.current === room) syncMembers(room);
    });
    micQueue.current = work.catch(() => {});
    return work;
  }, [canTransmit, setCallMicrophoneEnabled, syncMembers]);

  const changeTalkSettings = useCallback((settings: TalkSettings) => {
    talkSettingsRef.current = settings;
    closeTalkGate();
    saveTalkSettings(settings);
    setTalkSettings(settings);
    const room = roomRef.current;
    if (room) void syncCallMicrophone(room).catch(cause => setError(messageFor(cause)));
  }, [closeTalkGate, syncCallMicrophone]);

  const setTalkSetup = useCallback((open: boolean) => {
    talkSetupRef.current = open;
    if (open) closeTalkGate();
    setTalkSetupOpen(open);
    const room = roomRef.current;
    if (room) void syncCallMicrophone(room).catch(cause => setError(messageFor(cause)));
  }, [closeTalkGate, syncCallMicrophone]);

  useEffect(() => {
    if (!supportsPushToTalk || talkSetupOpen || status !== 'connected' || talkSettings.mode !== 'push-to-talk' || !talkSettings.shortcut) return;
    const id = ++nextTalkWatch;
    let cancelled = false;
    let detach: (() => void) | undefined;
    void listen<{ id: number; down: boolean }>('push-to-talk-state', ({ payload }) => {
      const room = roomRef.current;
      if (cancelled || talkSetupRef.current || payload.id !== id || !room || room.state !== 'connected' ||
        talkSettingsRef.current !== talkSettings) return;
      heldRef.current = payload.down;
      setTalkHeld(payload.down);
      void syncCallMicrophone(room).catch(cause => setError(messageFor(cause)));
    }).then(async unlisten => {
      if (cancelled) { unlisten(); return; }
      detach = unlisten;
      await invoke('watch_push_to_talk', { id, shortcut: talkSettings.shortcut });
      if (cancelled) await invoke('stop_push_to_talk', { id });
      else setError(current => current?.startsWith('Could not start push-to-talk.') ? null : current);
    }).catch(cause => {
      if (!cancelled) {
        closeTalkGate();
        const detail = cause instanceof Error ? cause.message : String(cause);
        setError(/command.*not found|not found.*command/i.test(detail)
          ? 'Could not start push-to-talk. Restart using the latest NEEL desktop build.'
          : `Could not start push-to-talk. ${detail}`);
      }
    });
    return () => {
      cancelled = true;
      closeTalkGate();
      detach?.();
      void invoke('stop_push_to_talk', { id }).catch(() => {});
    };
  }, [closeTalkGate, status, syncCallMicrophone, talkSettings, talkSetupOpen]);

  const toggleMute = useCallback(async () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    const room = roomRef.current;
    if (room?.state === 'connected') {
      syncMembers(room);
      try {
        await syncCallMicrophone(room);
      } catch (cause) {
        if (!next) { mutedRef.current = true; setMuted(true); }
        setError(messageFor(cause));
      }
    }
  }, [syncCallMicrophone, syncMembers]);

  const toggleDeafen = useCallback(() => {
    const next = nextDeafenState(deafenedRef.current);
    deafenedRef.current = next;
    setDeafened(next);
    for (const elements of attachedRef.current.values()) for (const element of elements) applyListenerAudio(element);
    const room = roomRef.current;
    if (room?.state === 'connected') {
      syncMembers(room);
      void syncCallMicrophone(room).catch(cause => setError(messageFor(cause)));
    }
  }, [applyListenerAudio, syncCallMicrophone, syncMembers]);

  useEffect(() => {
    const room = roomRef.current;
    if (status !== 'connected' || !room || room.state !== 'connected') return;
    // LiveKit attributes are scoped to this participant.
    void room.localParticipant.setAttributes({ 'gcc.deafened': String(deafened), 'gcc.muted': String(muted) }).catch(() => {});
  }, [status, deafened, muted]);

  const leave = useCallback(() => cleanup(), [cleanup]);

  useEffect(() => {
    if (!onlineVoice || (status !== 'connected' && status !== 'reconnecting')) return;
    let active = true;
    let pending = false;
    const check = async () => {
      if (pending || !onlineRoomRef.current) return;
      const id = onlineRoomRef.current;
      pending = true;
      try {
        const result = await requestOnlineVoice<{ rooms: Array<{ id: string }> }>();
        if (active && onlineRoomRef.current === id && !result.rooms.some(room => room.id === id)) {
          await cleanup();
          setError('Your access to this voice room was removed.');
        }
      } catch (error) {
        if (active && onlineRoomRef.current === id && /session expired|sign in/i.test(String(error))) {
          await cleanup();
          setError('Your session expired. Sign in again.');
        }
      } finally { pending = false; }
    };
    const timer = window.setInterval(() => void check(), 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [status, cleanup]);

  const enableAudioPlayback = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    try {
      await room.startAudio();
      await Promise.all(Array.from(attachedRef.current.values()).flat().map(element => element.play()));
      setPlaybackBlocked(false);
    } catch {
      setError('Audio playback is still blocked. Check Windows output-device and app volume settings, then try again.');
    }
  }, []);

  useEffect(() => {
    const onPageHide = () => { void cleanup(); };
    window.addEventListener('pagehide', onPageHide);
    return () => { window.removeEventListener('pagehide', onPageHide); void cleanup(); };
  }, [cleanup]);

  useEffect(() => {
    const mode = sensitivity.mode;
    if (mode === 'continuous' || talkSettings.mode !== 'activity' || status !== 'connected' || muted || deafened) {
      gateOpenRef.current = false;
      setGateMeter({ level: -90, threshold: sensitivity.db, open: false, unavailable: false });
      return;
    }
    let context: AudioContext | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let analyser: AnalyserNode | undefined;
    let clone: MediaStreamTrack | undefined;
    let original: MediaStreamTrack | undefined;
    const gate = new VoiceGate();
    const samples = new Float32Array(1024);
    const release = () => {
      source?.disconnect();
      clone?.stop();
      source = undefined;
      clone = undefined;
      original = undefined;
    };
    const tick = () => {
      const room = roomRef.current;
      const track = room?.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
      if (!room || room.state !== 'connected' || !track || track.isMuted || !effectiveMicEnabled(mutedRef.current, deafenedRef.current)) {
        gateOpenRef.current = false;
        release();
        return;
      }
      const input = track.mediaStreamTrack;
      if (input.readyState !== 'live') { gateOpenRef.current = false; release(); return; }
      try {
        if (original !== input) {
          release();
          input.enabled = false;
          original = input;
          clone = input.clone();
          clone.enabled = true;
          context ??= new AudioContext();
          analyser ??= context.createAnalyser();
          analyser.fftSize = samples.length;
          source = context.createMediaStreamSource(new MediaStream([clone]));
          source.connect(analyser);
          if (context.state === 'suspended') void context.resume().catch(() => {});
        }
        if (!analyser || context?.state !== 'running') {
          input.enabled = false;
          gateOpenRef.current = false;
          setGateMeter({ level: -90, threshold: sensitivityRef.current.db, open: false, unavailable: true });
          return;
        }
        analyser.getFloatTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);
        const result = gate.update(20 * Math.log10(Math.max(rms, 0.000032)), performance.now(), mode, sensitivityRef.current.db);
        gateOpenRef.current = result.open;
        input.enabled = result.open && effectiveMicEnabled(mutedRef.current, deafenedRef.current) && !track.isMuted;
        setGateMeter({ ...result, unavailable: false });
      } catch {
        input.enabled = false;
        gateOpenRef.current = false;
        setGateMeter({ level: -90, threshold: sensitivityRef.current.db, open: false, unavailable: true });
      }
    };
    tick();
    const timer = window.setInterval(tick, 30);
    return () => {
      window.clearInterval(timer);
      release();
      if (context) void context.close().catch(() => {});
      gateOpenRef.current = false;
      const track = roomRef.current?.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
      if (track && !track.isMuted && effectiveMicEnabled(mutedRef.current, deafenedRef.current)) {
        track.mediaStreamTrack.enabled = sensitivityRef.current.mode === 'continuous' || talkSettingsRef.current.mode === 'push-to-talk';
      }
    };
  }, [sensitivity.mode, sensitivity.db, talkSettings.mode, status, muted, deafened]);

  const camera = useRoomCamera(roomRef, status);
  useMicrophoneProcessing(roomRef, status, setAudioDeviceNotice);
  return { camera, sensitivity, changeSensitivity, gateMeter, status, members, muted, deafened, error, playbackBlocked, screenShares, sharePerformance, focusedShareId, join, leave, toggleMute, toggleDeafen, toggleScreenShare, focusScreenShare, enableAudioPlayback, soundStatus, windowShareStarting, windowPickerOpen, setWindowPickerOpen, shareWindow, noiseSuppression, setNoiseSuppression, noiseSuppressionSupported, noiseSuppressionPending, noiseSuppressionError, getActiveMicrophone, audioDevices, audioDeviceNotice, changeAudioDevice, reconcileAudioDevices, outputSelectionSupported, talkSettings, changeTalkSettings, talkHeld, setTalkSetup, listenerAudio, changeListenerAudio, fullHdCapture, setFullHdCapture, screenContentHint, setScreenContentHint };
}
