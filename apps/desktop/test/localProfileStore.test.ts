import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useLocalProfileStore } from '../src/stores/useLocalProfileStore';

describe('local profile', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null), setItem: vi.fn() });
    useLocalProfileStore.setState({ username: '' });
  });

  it('saves only a local username without requiring an online account', () => {
    expect(useLocalProfileStore.getState().saveUsername('Local_Player')).toBeNull();
    expect(useLocalProfileStore.getState().username).toBe('Local_Player');
    expect(localStorage.setItem).toHaveBeenCalledWith('gcc.local-username', 'Local_Player');
  });

  it('rejects invalid local usernames', () => {
    expect(useLocalProfileStore.getState().saveUsername('x')).toContain('3–32');
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });
});
