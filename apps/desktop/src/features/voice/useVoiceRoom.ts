import { useCallback, useEffect, useRef, useState } from 'react';
import { createLocalAudioTrack, LocalAudioTrack, Participant, Room, RoomEvent, Track } from 'livekit-client';
import { effectiveMicEnabled, nextDeafenState, VoiceConnectionStatus } from './voiceState';

export interface VoiceMember {
  identity: string;
  name: string;
  isLocal: boolean;
  speaking: boolean;
  muted: boolean;
}

interface TokenResponse { serverUrl: string; token: string; identity: string }

function messageFor(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/permission|notallowed|denied/i.test(text)) return 'Microphone permission denied. Allow microphone access for GAMING-OCD in Windows privacy settings and try again.';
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

export function useVoiceRoom() {
  const roomRef = useRef<Room | null>(null);
  const joiningRef = useRef(false);
  const generationRef = useRef(0);
  const microphoneRef = useRef<LocalAudioTrack | null>(null);
  const attachedRef = useRef<Map<string, HTMLAudioElement[]>>(new Map());
  const mutedRef = useRef(false);
  const deafenedRef = useRef(false);
  const [status, setStatus] = useState<VoiceConnectionStatus>('disconnected');
  const [members, setMembers] = useState<VoiceMember[]>([]);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);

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

  const cleanup = useCallback(async () => {
    generationRef.current += 1;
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
    setStatus('disconnected');
    setPlaybackBlocked(false);
    joiningRef.current = false;
  }, []);

  const join = useCallback(async (roomName: string) => {
    if (joiningRef.current || roomRef.current) return;
    joiningRef.current = true;
    const generation = ++generationRef.current;
    setError(null);
    setStatus('connecting');
    try {
      // Start capture directly from the Join click so the desktop webview can request mic permission.
      const microphone = await createLocalAudioTrack();
      microphoneRef.current = microphone;
      if (generation !== generationRef.current) { microphone.stop(); return; }
      const response = await fetch(import.meta.env.VITE_VOICE_TOKEN_URL || 'http://127.0.0.1:8787/token', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ roomName, participantName: 'GCC Player' }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error || `Token service returned ${response.status}.`);
      }
      const { serverUrl, token } = await response.json() as TokenResponse;
      if (generation !== generationRef.current) return;
      const room = new Room({ adaptiveStream: false, dynacast: false });
      roomRef.current = room;
      room.on(RoomEvent.Reconnecting, () => setStatus('reconnecting'));
      room.on(RoomEvent.Reconnected, () => { setStatus('connected'); syncMembers(room); });
      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current === room) roomRef.current = null;
        microphoneRef.current?.stop();
        microphoneRef.current = null;
        for (const elements of attachedRef.current.values()) for (const element of elements) element.remove();
        attachedRef.current.clear();
        setStatus('disconnected'); setMembers([]); joiningRef.current = false;
      });
      room.on(RoomEvent.ParticipantConnected, () => syncMembers(room));
      room.on(RoomEvent.ParticipantDisconnected, () => syncMembers(room));
      room.on(RoomEvent.ParticipantNameChanged, () => syncMembers(room));
      room.on(RoomEvent.TrackMuted, () => syncMembers(room));
      room.on(RoomEvent.TrackUnmuted, () => syncMembers(room));
      room.on(RoomEvent.ActiveSpeakersChanged, speakers => syncMembers(room, new Set(speakers.map(p => p.identity))));
      room.on(RoomEvent.TrackSubscribed, (track, publication) => {
        if (track.kind !== Track.Kind.Audio) return;
        const element = track.attach();
        element.autoplay = true;
        element.muted = deafenedRef.current;
        element.dataset.voiceTrack = publication.trackSid;
        document.body.appendChild(element);
        attachedRef.current.set(publication.trackSid, [...(attachedRef.current.get(publication.trackSid) ?? []), element]);
        void element.play().then(() => setPlaybackBlocked(false)).catch(() => setPlaybackBlocked(true));
      });
      room.on(RoomEvent.TrackUnsubscribed, track => removeTrackElements(track));
      await room.connect(serverUrl, token);
      if (generation !== generationRef.current) { await room.disconnect(true); return; }
      setStatus('connected');
      syncMembers(room);
      await room.localParticipant.publishTrack(microphone);
      if (!effectiveMicEnabled(mutedRef.current, deafenedRef.current)) await microphone.mute();
      syncMembers(room);
    } catch (cause) {
      await cleanup();
      setError(messageFor(cause));
    } finally {
      if (generation === generationRef.current) joiningRef.current = false;
    }
  }, [cleanup, removeTrackElements, syncMembers]);

  const toggleMute = useCallback(async () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    const room = roomRef.current;
    if (room?.state === 'connected') {
      try { await room.localParticipant.setMicrophoneEnabled(effectiveMicEnabled(next, deafenedRef.current)); syncMembers(room); }
      catch (cause) { setError(messageFor(cause)); }
    }
  }, [syncMembers]);

  const toggleDeafen = useCallback(() => {
    const next = nextDeafenState(deafenedRef.current);
    deafenedRef.current = next;
    setDeafened(next);
    for (const elements of attachedRef.current.values()) for (const element of elements) element.muted = next;
    const room = roomRef.current;
    if (room?.state === 'connected') {
      void room.localParticipant.setMicrophoneEnabled(effectiveMicEnabled(mutedRef.current, next))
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

  return { status, members, muted, deafened, error, playbackBlocked, join, leave, toggleMute, toggleDeafen, enableAudioPlayback };
}
