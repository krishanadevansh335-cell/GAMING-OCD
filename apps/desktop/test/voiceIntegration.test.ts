import { beforeEach, describe, expect, it, vi } from 'vitest';

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), isTauri: vi.fn(() => true) }));
vi.mock('@tauri-apps/api/core', () => tauri);
import { requestOnlineVoice, squadAction } from '../src/services/onlineVoice';
import { readAudioPreferences, saveAudioPreferences } from '../src/services/audioPreferences';
import { soundboardService } from '../src/features/voice/soundboardService';

describe('voice service bridge', () => {
  beforeEach(() => {
    tauri.invoke.mockReset();
    tauri.isTauri.mockReturnValue(true);
  });

  it('requests authorized rooms and a room-scoped token through Tauri', async () => {
    tauri.invoke.mockResolvedValueOnce({ rooms: [] }).mockResolvedValueOnce({ token: 'test' });
    await expect(requestOnlineVoice()).resolves.toEqual({ rooms: [] });
    expect(tauri.invoke).toHaveBeenNthCalledWith(1, 'online_voice_request', { roomId: null });
    await requestOnlineVoice('room-id');
    expect(tauri.invoke).toHaveBeenNthCalledWith(2, 'online_voice_request', { roomId: 'room-id' });
  });

  it('surfaces a retryable error when the voice service is unavailable', async () => {
    tauri.invoke.mockRejectedValue('Voice connection failed.');
    await expect(requestOnlineVoice('room-id')).rejects.toThrow('temporarily unavailable');
  });

  it('routes squad and soundboard actions through the authenticated desktop bridge', async () => {
    tauri.invoke.mockResolvedValue({});
    await squadAction('room', 'Raid', 'squad-id');
    expect(tauri.invoke).toHaveBeenLastCalledWith('online_squad_action', {
      action: 'room', value: 'Raid', squadId: 'squad-id',
    });
    await soundboardService.favorite('room-id', 'sound-id', true);
    expect(tauri.invoke).toHaveBeenLastCalledWith('communication_api_request', {
      method: 'POST', path: '/v1/voice/soundboard/room-id/sounds/sound-id/favorite', body: { favorite: true },
    });
  });

  it('keeps online operations inside the desktop app', async () => {
    tauri.isTauri.mockReturnValue(false);
    await expect(requestOnlineVoice()).rejects.toThrow('desktop app');
    await expect(squadAction('list', '')).rejects.toThrow('desktop app');
    expect(tauri.invoke).not.toHaveBeenCalled();
  });
});

describe('audio preferences', () => {
  it('preserves device selections when saving voice settings', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    });
    try {
      saveAudioPreferences({ input: 'mic', output: 'speakers' });
      saveAudioPreferences({ noiseSuppression: false, sensitivityMode: 'manual', sensitivityDb: -40 });
      expect(readAudioPreferences()).toEqual({
        input: 'mic', output: 'speakers', noiseSuppression: false, sensitivityMode: 'manual', sensitivityDb: -40,
      });
    } finally { vi.unstubAllGlobals(); }
  });
});
