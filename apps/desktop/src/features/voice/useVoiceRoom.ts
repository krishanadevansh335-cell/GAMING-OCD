import { useCallback, useEffect, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { createLocalAudioTrack, LocalAudioTrack, Participant, RemoteTrackPublication, Room, RoomEvent, ScreenSharePresets, Track, VideoQuality } from 'livekit-client';
import { readAudioPreferences, saveAudioPreferences } from '../../services/audioPreferences';
import { runLoopbackPoc } from './loopbackPoc';
import { createSharedBufferTrack, nativeWindowSharing, startWindowVideo, stopWindowVideo, windowVideoActive } from './windowVideoCapture';
import { effectiveMicEnabled, nextDeafenState, VoiceConnectionStatus } from './voiceState';

export interface VoiceMember {
  identity: string;
  name: string;
  isLocal: boolean;
  speaking: boolean;
  muted: boolean;
}

export interface VoiceScreenShare {
  id: string;
  identity: string;
  name: string;
  isLocal: boolean;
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

function participantMember(participant: Participant, local: boolean, speakers: Set<string>): VoiceMember {
  const displayName = participant.name || participant.identity;
  return {
    identity: participant.identity,
    name: `${displayName} · ${participant.identity.slice(-4)}`,
    isLocal: local,
    speaking: speakers.has(participant.identity),
    muted: !participant.isMicrophoneEnabled,
  };
}

function microphoneOptions() {
  const { input, noiseSuppression } = readAudioPreferences();
  return { noiseSuppression, ...(input ? { deviceId: { exact: input } } : {}) };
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
  const joiningRef = useRef(false);
  const generationRef = useRef(0);
  const microphoneRef = useRef<LocalAudioTrack | null>(null);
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
  const shareSyncTimerRef = useRef<number | null>(null);
  const requestedScreenShareSidsRef = useRef<Set<string>>(new Set());
  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const [status, setStatus] = useState<VoiceConnectionStatus>('disconnected');
  const [members, setMembers] = useState<VoiceMember[]>([]);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);
  const [screenShares, setScreenShares] = useState<VoiceScreenShare[]>([]);
  const [focusedShareId, setFocusedShareId] = useState<string | null>(null);

  const syncMembers = useCallback((room: Room, speakers = new Set(room.activeSpeakers.map(p => p.identity))) => {
    setMembers([
      participantMember(room.localParticipant, true, speakers),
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
      for (const publication of participant.videoTrackPublications.values()) {
        if (publication.source !== Track.Source.ScreenShare) continue;
        const remotePublication = local ? null : publication as RemoteTrackPublication;
        if (remotePublication && !requestedScreenShareSidsRef.current.has(remotePublication.trackSid)) {
          requestedScreenShareSidsRef.current.add(remotePublication.trackSid);
          remotePublication.setSubscribed(true);
          remotePublication.setVideoQuality(VideoQuality.LOW);
        }
        shares.push({ id: publication.trackSid || `${participant.identity}-screen`, identity: participant.identity, name: participant.name || participant.identity, isLocal: local, track: publication.track ?? null, publication: remotePublication });
      }
    };
    collect(room.localParticipant, true);
    for (const participant of room.remoteParticipants.values()) collect(participant, false);
    setScreenShares(current => {
      const unchanged = current.length === shares.length && current.every((share, index) => {
        const next = shares[index];
        return share.id === next.id && share.name === next.name && share.track === next.track && share.publication === next.publication;
      });
      return unchanged ? current : shares;
    });
    setFocusedShareId(current => current && shares.some(share => share.id === current) ? current : null);
  }, []);

  const cleanup = useCallback(async () => {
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
  }, [stopWindowShare]);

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
          microphone = await createLocalAudioTrack(microphoneOptions());
          microphoneRef.current = microphone;
        } catch (cause) {
          mutedRef.current = true;
          setMuted(true);
          setError(messageFor(cause));
        }
      }
      if (generation !== generationRef.current) { microphone?.stop(); return; }
      const response = await fetch(import.meta.env.VITE_VOICE_TOKEN_URL || 'http://127.0.0.1:8787/token', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roomName, participantName: 'GCC Player' }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error || `Token service returned ${response.status}.`);
      }
      const { serverUrl, token, screenShareAudioPoc } = await response.json() as TokenResponse;
      if (generation !== generationRef.current) return;
      pocGrant.current = screenShareAudioPoc === 'NEEL';
      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;
      room.on(RoomEvent.Reconnecting, () => setStatus('reconnecting'));
      room.on(RoomEvent.Reconnected, () => { setStatus('connected'); syncMembers(room); syncScreenShares(room); });
      room.on(RoomEvent.Disconnected, () => {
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
          syncScreenShares(room);
        }
        syncMembers(room);
      });
      room.on(RoomEvent.TrackUnpublished, publication => {
        if (publication.source === Track.Source.ScreenShare) syncScreenShares(room);
        syncMembers(room);
      });
      room.on(RoomEvent.ActiveSpeakersChanged, speakers => syncMembers(room, new Set(speakers.map(p => p.identity))));
      room.on(RoomEvent.TrackSubscribed, (track, publication) => {
        if (publication.source === Track.Source.ScreenShare) {
          syncScreenShares(room);
          return;
        }
        if (track.kind !== Track.Kind.Audio) return;
        const element = track.attach();
        element.autoplay = true;
        element.muted = deafenedRef.current;
        element.dataset.voiceTrack = publication.trackSid;
        document.body.appendChild(element);
        attachedRef.current.set(publication.trackSid, [...(attachedRef.current.get(publication.trackSid) ?? []), element]);
        const { output } = readAudioPreferences();
        const sinkAudio = element as HTMLAudioElement & { setSinkId?: (deviceId: string) => Promise<void> };
        const playback = output && output !== 'default' && sinkAudio.setSinkId
          ? sinkAudio.setSinkId(output).then(() => element.play())
          : element.play();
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
          await room.localParticipant.publishTrack(microphone);
          if (!effectiveMicEnabled(mutedRef.current, deafenedRef.current)) await microphone.mute();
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
  }, [cleanup, noiseSuppressionSupported, removeTrackElements, stopSoundPoc, stopWindowShare, syncMembers, syncScreenShares]);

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
      await startWindowVideo(hwnd);
      session.signal.throwIfAborted();
      await source.ready;
      session.signal.throwIfAborted();
      await room.localParticipant.publishTrack(source.track, {
        source: Track.Source.ScreenShare, simulcast: true,
        screenShareEncoding: ScreenSharePresets.h720fps30.encoding,
        screenShareSimulcastLayers: [ScreenSharePresets.h360fps15],
      });
      published = true;
      session.signal.throwIfAborted();
      syncScreenShares(room);
      setWindowShareStarting(false);
      if (withSound) void startSoundPoc(hwnd);
      await new Promise<void>(resolve => {
        session.signal.addEventListener('abort', () => resolve(), { once: true });
        const check = async () => {
          if (session.signal.aborted) return;
          if (!await windowVideoActive().catch(() => false)) session.abort();
          else if (!session.signal.aborted) timer = window.setTimeout(() => void check(), 500);
        };
        void check();
      });
    } catch (cause) {
      if (!session.signal.aborted) setError(`Could not share that window. ${String(cause)}`);
    } finally {
      window.clearTimeout(timer);
      stopSoundPoc();
      await stopWindowVideo().catch(() => {});
      if (published && source) await room.localParticipant.unpublishTrack(source.track, true).catch(() => {});
      await source?.stop();
      windowShare.current = null;
      setWindowShareStarting(false);
      if (roomRef.current === room) syncScreenShares(room);
    }
  }, [startSoundPoc, stopSoundPoc, syncScreenShares]);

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
          resolution: ScreenSharePresets.h720fps30.resolution,
          systemAudio: 'exclude',
          selfBrowserSurface: 'exclude',
          contentHint: 'detail',
          ...(controller ? { controller } : {}),
        }, {
          source: Track.Source.ScreenShare,
          simulcast: true,
          screenShareEncoding: ScreenSharePresets.h720fps30.encoding,
          screenShareSimulcastLayers: [ScreenSharePresets.h360fps15],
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
  }, [stopWindowShare, syncScreenShares]);

  const focusScreenShare = useCallback((id: string | null) => {
    setFocusedShareId(id);
    const room = roomRef.current;
    if (!room) return;
    for (const share of screenShares) {
      if (share.publication) void share.publication.setVideoQuality(share.id === id ? VideoQuality.HIGH : VideoQuality.LOW);
    }
  }, [screenShares]);

  const toggleMute = useCallback(async () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    const room = roomRef.current;
    if (room?.state === 'connected') {
      try {
        await room.localParticipant.setMicrophoneEnabled(effectiveMicEnabled(next, deafenedRef.current), microphoneOptions());
        syncMembers(room);
      } catch (cause) {
        if (!next) { mutedRef.current = true; setMuted(true); }
        setError(messageFor(cause));
      }
    }
  }, [syncMembers]);

  const toggleDeafen = useCallback(() => {
    const next = nextDeafenState(deafenedRef.current);
    deafenedRef.current = next;
    setDeafened(next);
    for (const elements of attachedRef.current.values()) for (const element of elements) element.muted = next;
    const room = roomRef.current;
    if (room?.state === 'connected') {
      void room.localParticipant.setMicrophoneEnabled(effectiveMicEnabled(mutedRef.current, next), microphoneOptions())
        .then(() => syncMembers(room)).catch(cause => setError(messageFor(cause)));
    }
  }, [syncMembers]);

  const leave = useCallback(() => cleanup(), [cleanup]);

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

  return { status, members, muted, deafened, error, playbackBlocked, screenShares, focusedShareId, join, leave, toggleMute, toggleDeafen, toggleScreenShare, focusScreenShare, enableAudioPlayback, soundStatus, windowShareStarting, windowPickerOpen, setWindowPickerOpen, shareWindow, noiseSuppression, setNoiseSuppression, noiseSuppressionSupported, noiseSuppressionPending, noiseSuppressionError, getActiveMicrophone };
}
