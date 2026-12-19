import { create } from 'zustand';
import { Game, LaunchResult } from '../types/game';
import { tauriBridge } from '../services/tauriBridge';

interface GameState {
  games: Game[];
  selectedGame: Game | null;
  activeTab: string;
  isLoading: boolean;
  libraryError: string | null;
  activeSession: LaunchResult | null;
  setActiveTab: (tab: string) => void;
  setSelectedGame: (game: Game | null) => void;
  loadGames: () => Promise<void>;
  launchCurrentGame: (id: string) => Promise<LaunchResult>;
}

export const useGameStore = create<GameState>((set) => ({
  games: [],
  selectedGame: null,
  activeTab: 'library',
  isLoading: false,
  libraryError: null,
  activeSession: null,
  setActiveTab: (tab) => set({ activeTab: tab }),
  setSelectedGame: (game) => set({ selectedGame: game }),
  loadGames: async () => {
    set({ isLoading: true, libraryError: null });
    try {
      const list = await tauriBridge.listGames();
      set({ games: list, selectedGame: list[0] ?? null });
    } catch (error) {
      set({ libraryError: String(error) });
    } finally {
      set({ isLoading: false });
    }
  },
  launchCurrentGame: async (id: string) => {
    const res = await tauriBridge.launchGame(id);
    set({ activeSession: res });
    return res;
  },
}));
