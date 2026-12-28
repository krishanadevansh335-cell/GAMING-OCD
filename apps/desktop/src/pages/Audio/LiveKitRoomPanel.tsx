import React, { useEffect, useState } from 'react';
import type { useVoiceRoom } from '../../features/voice/useVoiceRoom';
import { VoiceRoomStage } from '../../features/voice/VoiceRoomStage';
import { onlineVoice, requestOnlineVoice, type OnlineVoiceRoom } from '../../services/onlineVoice';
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
  const [onlineRooms, setOnlineRooms] = useState<OnlineVoiceRoom[]>([]);
  const [revision, setRevision] = useState(0);
  const account = useCommunicationStore(state => state.profile);
  const rooms = onlineVoice ? onlineRooms : voiceRooms;
  const selectedRoom = rooms.find(room => room.id === roomName);

  useEffect(() => {
    let active = true;
    let pending = false;
    const tokenUrl = import.meta.env.VITE_VOICE_TOKEN_URL || 'http://127.0.0.1:8787/token';
    const roomsUrl = `${tokenUrl.replace(/\/token\/?$/, '')}/rooms`;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        if (onlineVoice) {
          if (!account) throw new Error('Sign in to view voice rooms.');
          const result = await requestOnlineVoice<{ rooms: OnlineVoiceRoom[] }>();
          if (!active) return;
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
      } catch {
        if (!active) return;
        if (onlineVoice) { setOnlineRooms([]); setParticipants([]); }
        setOccupancyUnavailable(true);
        setOccupancyLoaded(true);
      } finally { pending = false; }
    };
    setOccupancyLoaded(false);
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [roomName, account, revision]);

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
      <VoiceRoomStage
        canJoin={Boolean(selectedRoom)}
        notice={onlineVoice && !account ? 'Sign in to join a squad voice room.' : onlineVoice && occupancyUnavailable ? 'Online voice service is unavailable. Check your session and connection.' : undefined}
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
