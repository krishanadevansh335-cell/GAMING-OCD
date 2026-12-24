import { create } from 'zustand';
import { Game, GameSession, LaunchOutcome } from '../types/game';
import { tauriBridge } from '../services/tauriBridge';
import { parseLegacyFavoriteIds } from '../services/libraryModel.mjs';
import { applyProfilePreset, finishSessionPreset } from '../services/sessionPreset';

interface GameState {
  games: Game[];
  selectedGame: Game | null;
  activeTab: string;
  isLoading: boolean;
  libraryError: string | null;
  providerErrors: { provider: string; message: string }[];
  sessions: GameSession[];
  activeSession: LaunchOutcome | null;
  setActiveTab: (tab: string) => void;
  setSelectedGame: (game: Game | null) => void;
  loadGames: () => Promise<void>;
  launchCurrentGame: (id: string, skipProfilePreset?: boolean) => Promise<LaunchOutcome>;
  setFavorite: (game: Game, favorite: boolean) => Promise<void>;
  loadSessions: () => Promise<void>;
  refreshGames: () => Promise<void>;
  updateLaunchLifecycle: (outcome: LaunchOutcome) => void;
}

async function migrateSavedLegacyFavorites() {
  if (!tauriBridge.isDesktop) return;
  const key = 'gaming-ocd.launcher.favorites';
  const rawValue = localStorage.getItem(key);
  if (!rawValue) return;
  const unresolved = await tauriBridge.migrateLegacyFavorites(parseLegacyFavoriteIds(rawValue));
  if (unresolved.length > 0) localStorage.setItem(key, JSON.stringify(unresolved));
  else localStorage.removeItem(key);
}

export const useGameStore = create<GameState>((set, get) => ({
  games: [],
  selectedGame: null,
  activeTab: 'home',
  isLoading: false,
  libraryError: null,
  providerErrors: [],
  sessions: [],
  activeSession: null,
  setActiveTab: (tab) => set({ activeTab: tab }),
  setSelectedGame: (game) => set({ selectedGame: game }),
  loadGames: async () => {
    set({ isLoading: true, libraryError: null, providerErrors: [] });
    try {
      if (tauriBridge.isDesktop) {
        await tauriBridge.initializeLibrary();
        await migrateSavedLegacyFavorites();
      }
      const [result, sessions] = await Promise.all([
        tauriBridge.listGames(),
        tauriBridge.getGameSessions(),
      ]);
      set({ games: result.games, selectedGame: result.games.find(g => g.id === get().selectedGame?.id) ?? result.games[0] ?? null, providerErrors: result.provider_errors, sessions });
    } catch (error) {
      set({ libraryError: String(error) });
    } finally {
      set({ isLoading: false });
    }
  },
  launchCurrentGame: async (id: string, skipProfilePreset = false) => {
    set({ activeSession: { status: 'requested', game_id: id } });
    let applied = false;
    try {
      if (!skipProfilePreset) applied = await applyProfilePreset(id);
      const res = await tauriBridge.launchGame(id);
      get().updateLaunchLifecycle(res);
      if (res.status === 'failed' && applied) await finishSessionPreset(id);
      return res;
    } catch (error) {
      if (applied) await finishSessionPreset(id);
      get().updateLaunchLifecycle({ status: 'failed', game_id: id, game_title: null, reason: String(error) });
      throw error;
    }
  },
  setFavorite: async (game, favorite) => {
    await tauriBridge.setGameFavorite(game.id, favorite);
    set(state => ({ games: state.games.map(item => item.id === game.id ? { ...item, is_favorite: favorite } : item) }));
  },
  loadSessions: async () => {
    try {
      const sessions = await tauriBridge.getGameSessions();
      set({ sessions });
    } catch (error) {
      set({ libraryError: `Could not load session history: ${String(error)}` });
    }
  },
  refreshGames: async () => {
    set({ isLoading: true, libraryError: null, providerErrors: [] });
    try {
      await tauriBridge.refreshGames();
      await migrateSavedLegacyFavorites();
      const [result, sessions] = await Promise.all([
        tauriBridge.listGames(),
        tauriBridge.getGameSessions(),
      ]);
      set({ games: result.games, selectedGame: result.games.find(g => g.id === get().selectedGame?.id) ?? result.games[0] ?? null, providerErrors: result.provider_errors, sessions });
    } catch (error) {
      set({ libraryError: String(error) });
    } finally {
      set({ isLoading: false });
    }
  },
  updateLaunchLifecycle: (outcome) => {
    set(state => {
      const current = state.activeSession;
      if (current?.status === 'requested' && current.launch_token && outcome.status !== 'requested'
        && 'process' in outcome && current.launch_token !== outcome.process.launch_token) return {};
      if (current?.status === 'exited' && outcome.status === 'running'
        && current.process.launch_token === outcome.process.launch_token) return {};
      if (current?.status === 'requested' && current.launch_token && outcome.status === 'requested'
        && current.launch_token !== outcome.launch_token) return {};
      if (
        outcome.status === 'exited'
        && state.activeSession?.status === 'running'
        && state.activeSession.process.launch_token !== outcome.process.launch_token
      ) return {};
      return { activeSession: outcome };
    });
    if (outcome.status !== 'requested') void get().loadSessions();
  },
}));
