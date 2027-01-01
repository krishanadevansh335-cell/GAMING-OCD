import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(), isTauri: vi.fn(), check: vi.fn(), relaunch: vi.fn(), getVersion: vi.fn(),
}));
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke, isTauri: mocks.isTauri }));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: mocks.check }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: mocks.relaunch }));
vi.mock('@tauri-apps/api/app', () => ({ getVersion: mocks.getVersion }));
import { useUpdaterStore } from '../src/store/useUpdaterStore';

beforeEach(() => {
  vi.resetAllMocks();
  mocks.isTauri.mockReturnValue(true);
  mocks.invoke.mockResolvedValue(true);
  useUpdaterStore.setState({ status: 'idle', pendingUpdate: null, error: null, lastAttemptAt: 0, recoveryMessage: null, promptDismissed: false, downloadedBytes: 0, contentLength: null });
});

describe('signed updates', () => {
  it('does not contact the feed without a configured trust key', async () => {
    mocks.invoke.mockResolvedValue(false);
    await useUpdaterStore.getState().checkForUpdate(true);
    expect(useUpdaterStore.getState().status).toBe('unsupported');
    expect(mocks.check).not.toHaveBeenCalled();
  });

  it('throttles automatic checks and leaves installation to the user', async () => {
    const update = { version: '1.2.3', close: vi.fn(), downloadAndInstall: vi.fn() };
    mocks.check.mockResolvedValue(update);
    await useUpdaterStore.getState().checkForUpdate(true);
    await useUpdaterStore.getState().checkForUpdate(true);
    expect(mocks.check).toHaveBeenCalledTimes(1);
    expect(update.downloadAndInstall).not.toHaveBeenCalled();
    expect(useUpdaterStore.getState().status).toBe('available');
  });

  it('reports signature failures without restarting', async () => {
    const update = { downloadAndInstall: vi.fn().mockRejectedValue(new Error('Invalid signature')) };
    useUpdaterStore.setState({ status: 'available', pendingUpdate: update as never });
    await useUpdaterStore.getState().installUpdate();
    expect(useUpdaterStore.getState().status).toBe('error');
    expect(useUpdaterStore.getState().error).toContain('Invalid signature');
    expect(mocks.relaunch).not.toHaveBeenCalled();
  });

  it('offers a restart when relaunch fails after installation', async () => {
    const update = { downloadAndInstall: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined) };
    mocks.relaunch.mockRejectedValue(new Error('Restart unavailable'));
    useUpdaterStore.setState({ status: 'available', pendingUpdate: update as never });
    await useUpdaterStore.getState().installUpdate();
    expect(update.close).toHaveBeenCalled();
    expect(useUpdaterStore.getState().status).toBe('restart-required');
    expect(useUpdaterStore.getState().pendingUpdate).toBeNull();
  });

  it('detects an interrupted installation on the next startup', async () => {
    const storage = { getItem: vi.fn().mockReturnValue('{"from":"1.0.0","to":"1.1.0"}'), removeItem: vi.fn() };
    vi.stubGlobal('localStorage', storage);
    try {
      mocks.getVersion.mockResolvedValue('1.0.0');
      await useUpdaterStore.getState().recoverInterruptedUpdate();
      expect(useUpdaterStore.getState().recoveryMessage).toContain('did not finish');
      expect(storage.removeItem).toHaveBeenCalled();
      await useUpdaterStore.getState().checkForUpdate(true);
      expect(mocks.check).not.toHaveBeenCalled();
    } finally { vi.unstubAllGlobals(); }
  });
});
