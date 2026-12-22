import React, { useEffect, useState } from 'react';
import type { useVoiceRoom } from '../../features/voice/useVoiceRoom';
import { VoiceRoomStage } from '../../features/voice/VoiceRoomStage';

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
  const selectedRoom = voiceRooms.find(room => room.id === roomName) ?? voiceRooms[0];

  useEffect(() => {
    let active = true;
    const tokenUrl = import.meta.env.VITE_VOICE_TOKEN_URL || 'http://127.0.0.1:8787/token';
    const roomsUrl = `${tokenUrl.replace(/\/token\/?$/, '')}/rooms`;
    const refresh = async () => {
      try {
        const response = await fetch(roomsUrl, { signal: AbortSignal.timeout(4500) });
        if (!response.ok) throw new Error('Voice room presence is unavailable.');
        const result = await response.json() as VoiceOccupancyResponse;
        if (!active) return;
        setParticipants(result.rooms.find(room => room.roomName === roomName)?.participants ?? []);
        setOccupancyUnavailable(false);
        setOccupancyLoaded(true);
      } catch {
        if (!active) return;
        setOccupancyUnavailable(true);
        setOccupancyLoaded(true);
      }
    };
    setOccupancyLoaded(false);
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => { active = false; window.clearInterval(timer); };
  }, [roomName]);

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
          <select value={roomName} onChange={event => changeRoom(event.target.value)} disabled={voice.status === 'connecting'}>
            {voiceRooms.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}
          </select>
        </label>
      </header>
      <VoiceRoomStage
        roomName={selectedRoom.name}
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
