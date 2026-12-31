import { invoke, isTauri } from '@tauri-apps/api/core';
import { create } from 'zustand';

// Only restore presets explicitly applied for a dashboard launch.
export const useSessionPreset = create<{ owner: string | null; error: string; claim: (id: string) => void; clear: () => void; fail: (error: string) => void }>(set => ({
  owner: null, error: '', claim: owner => set({ owner, error: '' }),
  clear: () => set({ owner: null, error: '' }), fail: error => set({ error }),
}));
export function claimSessionPreset(gameId: string) { useSessionPreset.getState().claim(gameId); }
export async function applyProfilePreset(gameId: string): Promise<boolean> {
  if (!isTauri()) return false;
  const profile = await invoke<{ apply_power_on_launch: boolean; power_preset_id: string | null }>('get_game_profile', { id: gameId });
  if (!profile.apply_power_on_launch || !profile.power_preset_id) return false;
  const state = await invoke<{ pending_recovery: unknown }>('get_game_mode_presets_state');
  if (state.pending_recovery || useSessionPreset.getState().owner) {
    throw new Error('Restore the existing power preset before launching with a game profile.');
  }
  const result = await invoke<{ applied: boolean; message: string }>('apply_game_mode_preset', { presetId: profile.power_preset_id });
  if (!result.applied) throw new Error(result.message);
  claimSessionPreset(gameId);
  return true;
}
export async function finishSessionPreset(gameId: string): Promise<void> {
  const state = useSessionPreset.getState();
  if (state.owner !== gameId || !isTauri()) return;
  try { await invoke('restore_game_mode_preset'); state.clear(); }
  catch (error) { state.fail(`Could not restore session power plan: ${String(error)}`); }
}
