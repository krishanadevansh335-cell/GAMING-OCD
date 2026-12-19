import { create } from 'zustand';
import { Participant, RoomClient } from '../services/roomClient';

interface RoomState {
  connected: boolean;
  busy: boolean;
  muted: boolean;
  deafened: boolean;
  sharing: boolean;
  people: Participant[];
  invite: { code: string; qr: string } | null;
  error: string;
  connect: (mode: 'host' | 'join', name: string, addressOrCode: string) => Promise<void>;
  leave: () => Promise<void>;
  setMuted: (value: boolean) => void;
  setDeafened: (value: boolean) => void;
  toggleShare: () => Promise<void>;
}

let client: RoomClient | null = null;
export const useRoomStore = create<RoomState>((set, get) => ({
  connected: false, busy: false, muted: false, deafened: false, sharing: false,
  people: [], invite: null, error: '',
  connect: async (mode, name, addressOrCode) => {
    if (client) return;
    set({ busy: true, error: '' });
    const next = new RoomClient(people => set({ people }), error => set({ error }));
    client = next;
    try {
      const invite = mode === 'host' ? await next.host(name, addressOrCode) : await next.join(name, addressOrCode);
      set({ connected: true, invite });
    } catch (error) {
      await next.close();
      client = null;
      set({ error: String(error), connected: false, people: [] });
    } finally { set({ busy: false }); }
  },
  leave: async () => {
    const current = client;
    client = null;
    if (current) await current.close();
    set({ connected: false, muted: false, deafened: false, sharing: false, people: [], invite: null, error: '' });
  },
  setMuted: value => { client?.mute(value); set({ muted: value }); },
  setDeafened: value => { client?.deafen(value); set({ deafened: value }); },
  toggleShare: async () => {
    if (!client) return;
    if (get().sharing) { client.stopScreen(); set({ sharing: false }); return; }
    try {
      await client.shareScreen(() => set({ sharing: false }));
      set({ sharing: true, error: '' });
    } catch (error) { set({ error: String(error) }); }
  },
}));
