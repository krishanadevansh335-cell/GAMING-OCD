import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyProfilePreset, claimSessionPreset, finishSessionPreset, useSessionPreset } from '../src/services/sessionPreset';
import { invoke } from '@tauri-apps/api/core';

vi.mock('@tauri-apps/api/core', () => ({ isTauri: () => true, invoke: vi.fn() }));

describe('dashboard preset ownership', () => {
  beforeEach(() => { useSessionPreset.getState().clear(); vi.mocked(invoke).mockReset(); });
  it('only restores the game that owns the preset', async () => {
    claimSessionPreset('a');
    await finishSessionPreset('b');
    expect(invoke).not.toHaveBeenCalled();
    await finishSessionPreset('a');
    expect(invoke).toHaveBeenCalledWith('restore_game_mode_preset');
    expect(useSessionPreset.getState().owner).toBeNull();
  });
  it('retains ownership and exposes restore failures', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('unavailable'));
    claimSessionPreset('a');
    await finishSessionPreset('a');
    expect(useSessionPreset.getState().owner).toBe('a');
    expect(useSessionPreset.getState().error).toContain('unavailable');
  });
  it('leaves power settings alone by default', async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ apply_power_on_launch: false, power_preset_id: null });
    expect(await applyProfilePreset('a')).toBe(false);
    expect(invoke).toHaveBeenCalledTimes(1);
  });
  it('applies an opted-in preset and records its owner', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce({ apply_power_on_launch: true, power_preset_id: 'gaming' })
      .mockResolvedValueOnce({ pending_recovery: null })
      .mockResolvedValueOnce({ applied: true });
    expect(await applyProfilePreset('a')).toBe(true);
    expect(useSessionPreset.getState().owner).toBe('a');
  });
  it('does not replace an existing power plan journal', async () => {
    vi.mocked(invoke)
      .mockResolvedValueOnce({ apply_power_on_launch: true, power_preset_id: 'gaming' })
      .mockResolvedValueOnce({ pending_recovery: { preset_id: 'balanced' } });
    await expect(applyProfilePreset('a')).rejects.toThrow('Restore the existing');
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});
