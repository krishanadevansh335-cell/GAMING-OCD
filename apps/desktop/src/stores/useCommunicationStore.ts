import { create } from 'zustand';
import { communicationService, type CommunicationProfile, type CommunicationStatus } from '../services/communicationService';

interface CommunicationState {
  profile: CommunicationProfile | null;
  status: CommunicationStatus;
  loading: boolean;
  error: string | null;
  restore: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateProfile: (displayName: string) => Promise<void>;
  setStatus: (status: CommunicationStatus) => void;
  clearError: () => void;
}
export const useCommunicationStore = create<CommunicationState>((set) => ({
  profile: null, status: 'disconnected', loading: false, error: null,
  restore: async () => {
    set({ loading: true, error: null });
    try { const profile = await communicationService.restore(); set({ profile, loading: false }); }
    catch (e) { set({ loading: false, error: message(e) }); }
  },
  login: async (username, password) => {
    set({ loading: true, error: null });
    try { const profile = await communicationService.login(username, password); set({ profile, loading: false }); }
    catch (e) { set({ loading: false, error: message(e) }); throw e; }
  },
  register: async (username, password) => {
    set({ loading: true, error: null });
    try { const profile = await communicationService.register(username, password); set({ profile, loading: false }); }
    catch (e) { set({ loading: false, error: message(e) }); throw e; }
  },
  logout: async () => {
    set({ loading: true, error: null });
    try { await communicationService.logout(); set({ profile: null, status: 'disconnected', loading: false }); }
    catch (e) { set({ loading: false, error: message(e) }); throw e; }
  },
  updateProfile: async displayName => {
    set({ loading: true, error: null });
    try { const profile = await communicationService.updateProfile(displayName); set({ profile, loading: false }); }
    catch (e) { set({ loading: false, error: message(e) }); throw e; }
  },
  setStatus: status => set({ status }),
  clearError: () => set({ error: null }),
}));
function message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
