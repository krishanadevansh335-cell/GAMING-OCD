import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useCommunicationStore } from '../../stores/useCommunicationStore';
import { useVoiceRoom } from './useVoiceRoom';
import { useSoundboardPlayback } from './useSoundboardPlayback';

function useVoiceController() {
  const voice = useVoiceRoom();
  const accountId = useCommunicationStore(s => s.profile?.id);
  const previousAccount = useRef(accountId);
  const [roomId, setRoomId] = useState<string | null>(null);
  const playback = useSoundboardPlayback(voice.status === 'connected' ? roomId ?? undefined : undefined, voice.deafened);

  useEffect(() => {
    if (previousAccount.current && previousAccount.current !== accountId) {
      void voice.leave();
      setRoomId(null);
    }
    previousAccount.current = accountId;
  }, [accountId, voice.leave]);

  async function join(id: string) {
    if (!accountId || voice.status !== 'disconnected') return;
    setRoomId(id);
    await voice.join(id);
  }
  async function leave() {
    await voice.leave();
    setRoomId(null);
  }
  return { voice, playback, roomId, join, leave };
}

const VoiceContext = createContext<ReturnType<typeof useVoiceController> | null>(null);
export function VoiceProvider({ children }: { children: ReactNode }) {
  const controller = useVoiceController();
  return <VoiceContext.Provider value={controller}>{children}</VoiceContext.Provider>;
}
export function useVoiceControllerContext() {
  const controller = useContext(VoiceContext);
  if (!controller) throw new Error('VoiceProvider is required.');
  return controller;
}
