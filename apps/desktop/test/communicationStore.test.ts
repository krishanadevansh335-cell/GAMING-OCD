import { beforeEach, describe, expect, it, vi } from 'vitest';

const { service } = vi.hoisted(() => ({ service: {
  login: vi.fn(), register: vi.fn(), restore: vi.fn(), storageWarning: vi.fn(), logout: vi.fn(), updateProfile: vi.fn(), chooseUsername: vi.fn(),
} }));
vi.mock('../src/services/communicationService', () => ({ communicationService: service }));
import { useCommunicationStore } from '../src/stores/useCommunicationStore';

const profile = { id: 'u-1', username: 'player', display_name: 'Player', created_at: '2026-01-01T00:00:00Z' };
describe('communication account state', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    service.storageWarning.mockResolvedValue(null);
    useCommunicationStore.setState({ profile: null, status: 'disconnected', loading: false, error: null, storageWarning: null });
  });
  it('stores the server profile after successful login and clears it on logout', async () => {
    service.login.mockResolvedValueOnce(profile);
    service.logout.mockResolvedValueOnce(undefined);
    await useCommunicationStore.getState().login('player', 'password');
    expect(useCommunicationStore.getState().profile).toEqual(profile);
    await useCommunicationStore.getState().logout();
    expect(useCommunicationStore.getState().profile).toBeNull();
  });
  it('surfaces authentication failures without creating a local session', async () => {
    service.login.mockRejectedValueOnce(new Error('Invalid username or password.'));
    await expect(useCommunicationStore.getState().login('player', 'wrong')).rejects.toThrow('Invalid username or password.');
    expect(useCommunicationStore.getState().profile).toBeNull();
    expect(useCommunicationStore.getState().error).toBe('Invalid username or password.');
  });
  it('restores profile state from the desktop credential bridge', async () => {
    service.restore.mockResolvedValueOnce(profile);
    await useCommunicationStore.getState().restore();
    expect(useCommunicationStore.getState().profile?.username).toBe('player');
  });
  it('stores the chosen unique username and clears the onboarding flag', async () => {
    const completed = { ...profile, username: 'my_gamer_id', needs_username: false };
    service.chooseUsername.mockResolvedValueOnce(completed);
    useCommunicationStore.setState({ profile: { ...profile, username: 'google_internal', needs_username: true } });
    await useCommunicationStore.getState().chooseUsername('my_gamer_id');
    expect(service.chooseUsername).toHaveBeenCalledWith('my_gamer_id');
    expect(useCommunicationStore.getState().profile).toEqual(completed);
  });
  it('keeps onboarding active when the username is already taken', async () => {
    service.chooseUsername.mockRejectedValueOnce(new Error('That username is already taken. Try another one.'));
    useCommunicationStore.setState({ profile: { ...profile, username: 'google_internal', needs_username: true } });
    await expect(useCommunicationStore.getState().chooseUsername('taken')).rejects.toThrow('already taken');
    expect(useCommunicationStore.getState().profile?.needs_username).toBe(true);
    expect(useCommunicationStore.getState().error).toContain('already taken');
  });
  it('keeps the communication account optional when credential storage is unavailable', async () => {
    service.login.mockResolvedValueOnce(profile);
    service.storageWarning.mockResolvedValueOnce('Session will last until the app closes.');
    await useCommunicationStore.getState().login('player', 'password');
    expect(useCommunicationStore.getState().profile).toEqual(profile);
    expect(useCommunicationStore.getState().storageWarning).toContain('until the app closes');
  });
});
