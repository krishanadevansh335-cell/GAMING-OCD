import React, { useEffect, useRef, useState } from 'react';
import type { useVoiceRoom } from '../../features/voice/useVoiceRoom';
import { VoiceRoomStage } from '../../features/voice/VoiceRoomStage';
import { onlineVoice, requestOnlineVoice, type OnlineVoiceRoom } from '../../services/onlineVoice';
import { retryVoicePresence, isTemporaryVoiceError, retryDelay } from '../../services/voicePresenceRetry';
import { useCommunicationStore } from '../../stores/useCommunicationStore';
import { OnlineSquadControls } from './OnlineSquadControls';

interface VoiceParticipantPresence { identity: string; name: string }
interface VoiceOccupancyResponse { rooms: Array<{ roomName: string; participants: VoiceParticipantPresence[] }> }

const voiceRooms = [
  { id: 'voice-duo', name: 'Duo lounge' },
  { id: 'voice-squad', name: '5-Stack' },
];

export interface LiveKitRoomPanelProps {
  voice: ReturnType<typeof useVoiceRoom>;
  roomName: string;
  setRoomName: (name: string) => void;
}

export const LiveKitRoomPanel: React.FC<LiveKitRoomPanelProps> = ({ voice, roomName, setRoomName }) => {
  const [participants, setParticipants] = useState<VoiceParticipantPresence[]>([]);
  const [occupancyLoaded, setOccupancyLoaded] = useState(false);
  const [occupancyUnavailable, setOccupancyUnavailable] = useState(false);
  const [notice, setNotice] = useState('');
  const [retry, setRetry] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const inFlight = useRef<Promise<unknown> | null>(null);
  const [onlineRooms, setOnlineRooms] = useState<OnlineVoiceRoom[]>([]);
  const [revision, setRevision] = useState(0);
  const account = useCommunicationStore(state => state.profile);
  const rooms = onlineVoice ? onlineRooms : voiceRooms;
  const selectedRoom = rooms.find(room => room.id === roomName);

  useEffect(() => {
    let active = true;
    let pending = false;
    const controller = new AbortController();
    let timer: number | undefined;
    let failures = 0;
    let nextDelay: number | null = 5000;
    const tokenUrl = import.meta.env.VITE_VOICE_TOKEN_URL || 'http://127.0.0.1:8787/token';
    const roomsUrl = `${tokenUrl.replace(/\/token\/?$/, '')}/rooms`;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        if (onlineVoice) {
          if (!account) throw new Error('Sign in to view voice rooms.');
          const result = await retryVoicePresence(
            async () => {
              // Tauri invocations cannot be aborted. Wait for an older invocation
              // before starting another, and discard its result after cancellation.
              while (inFlight.current) {
                try { await inFlight.current; } catch { /* Previous request failed. */ }
                if (controller.signal.aborted) throw new Error('Cancelled');
              }
              if (controller.signal.aborted) throw new Error('Cancelled');
              const request = requestOnlineVoice<{ rooms: OnlineVoiceRoom[] }>();
              inFlight.current = request;
              try { return await request; }
              finally { if (inFlight.current === request) inFlight.current = null; }
            },
            controller.signal,
            () => { if (active) setNotice('Voice service is temporarily unavailable. Retrying...'); },
          );
          if (!active) return;
          failures = 0;
          nextDelay = 5000;
          setNotice('');
          setRetry(false);
          setOnlineRooms(result.rooms);
          setParticipants(result.rooms.find(room => room.id === roomName)?.participants ?? []);
          setOccupancyUnavailable(false);
          setOccupancyLoaded(true);
          return;
        }
        const response = await fetch(roomsUrl, { signal: AbortSignal.timeout(4500) });
        if (!response.ok) throw new Error('Voice room presence is unavailable.');
        const result = await response.json() as VoiceOccupancyResponse;
        if (!active) return;
        setParticipants(result.rooms.find(room => room.roomName === roomName)?.participants ?? []);
        setOccupancyUnavailable(false);
        setOccupancyLoaded(true);
      } catch (error) {
        if (!active) return;
        const temporary = isTemporaryVoiceError(error);
        failures = temporary ? Math.min(failures + 1, 4) : 0;
        nextDelay = temporary ? Math.max(Math.min(60000, 5000 * 2 ** failures), retryDelay(0, error, () => 0)) : null;
        setNotice(temporary ? 'Voice service could not be reached. Try again.' :
          String(error).includes('Sign in') || String(error).includes('session expired') ? 'Sign in again to view voice rooms.' :
          String(error).includes('access') ? 'You do not have access to this voice room.' :
          'Online voice service is unavailable. Check your session and connection.');
        setRetry(temporary);
        if (onlineVoice && !temporary) { setOnlineRooms([]); setParticipants([]); }
        setOccupancyUnavailable(true);
        setOccupancyLoaded(true);
      } finally {
        pending = false;
        if (active && nextDelay !== null) timer = window.setTimeout(() => void refresh(), nextDelay);
      }
    };
    setOccupancyLoaded(false);
    void refresh();

    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [roomName, account, revision, attempt]);

  useEffect(() => {
    if (!onlineVoice || !onlineRooms.length || onlineRooms.some(room => room.id === roomName)) return;
    if (voice.status !== 'disconnected') void voice.leave();
    setRoomName(onlineRooms[0].id);
  }, [onlineRooms, roomName, setRoomName, voice.status, voice.leave]);

  const changeRoom = (nextRoom: string) => {
    if (voice.status === 'connected' || voice.status === 'connecting' || voice.status === 'reconnecting') {
      void voice.leave();
    }
    setRoomName(nextRoom);
  };

  return (
    <section className="gcc-livekit-room">
      <header className="gcc-livekit-room-head">
        <div>
          <h3>Voice room</h3>
          <p>Live voice and screen sharing with your squad.</p>
        </div>
        <label>
          Room
          <select value={roomName} onChange={event => changeRoom(event.target.value)} disabled={voice.status === 'connecting' || !rooms.length}>
            {!rooms.length && <option value={roomName}>No available rooms</option>}
            {rooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
          </select>
        </label>
      </header>
      {onlineVoice && <OnlineSquadControls onChanged={() => setRevision(n => n + 1)} />}
      {onlineVoice && retry && <button className="join-voice-button" type="button" onClick={() => { setRetry(false); setNotice('Connecting to voice service...'); setAttempt(n => n + 1); }}>Retry voice connection</button>}
      <VoiceRoomStage
        soundboardRoomId={onlineVoice ? roomName : undefined}
        canJoin={Boolean(selectedRoom)}
        notice={onlineVoice && !account ? 'Sign in to join a squad voice room.' : onlineVoice && occupancyUnavailable ? notice : undefined}
        roomName={selectedRoom?.name ?? 'Voice rooms'}
        participants={participants}
        occupancyUnavailable={occupancyUnavailable}
        occupancyLoaded={occupancyLoaded}
        voice={voice}
        onJoin={() => void voice.join(roomName)}
        onLeave={() => void voice.leave()}
      />

    </section>
  );
};
