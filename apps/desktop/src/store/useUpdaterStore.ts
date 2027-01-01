import { invoke, isTauri } from '@tauri-apps/api/core';
import {
  check,
  type DownloadEvent,
  type Update,
} from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { getVersion } from '@tauri-apps/api/app';
import { create } from 'zustand';

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'installing'
  | 'restart-required'
  | 'error'
  | 'unsupported';

interface UpdaterState {
  status: UpdateStatus;
  pendingUpdate: Update | null;
  error: string | null;
  downloadedBytes: number;
  contentLength: number | null;
  promptDismissed: boolean;
  lastAttemptAt: number;
  recoveryMessage: string | null;
  recoverInterruptedUpdate: () => Promise<void>;
  dismissRecovery: () => void;
  checkForUpdate: (automatic?: boolean) => Promise<void>;
  installUpdate: () => Promise<void>;
  restartApp: () => Promise<void>;
  remindMeLater: () => void;
}

const UPDATE_JOURNAL = 'onyx-update-attempt-v1';
type UpdateAttempt = { from: string; to: string };
function readAttempt(): UpdateAttempt | null {
  try {
    const value = JSON.parse(localStorage.getItem(UPDATE_JOURNAL) ?? 'null') as UpdateAttempt | null;
    return value && typeof value.from === 'string' && typeof value.to === 'string' ? value : null;
  } catch { return null; }
}
function writeAttempt(attempt: UpdateAttempt | null) {
  try {
    if (attempt) localStorage.setItem(UPDATE_JOURNAL, JSON.stringify(attempt));
    else localStorage.removeItem(UPDATE_JOURNAL);
  } catch { /* Storage can be unavailable in restricted webviews. */ }
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function onDownloadEvent(event: DownloadEvent) {
  const update = useUpdaterStore.getState();
  switch (event.event) {
    case 'Started':
      useUpdaterStore.setState({
        status: 'downloading',
        downloadedBytes: 0,
        contentLength: event.data.contentLength ?? null,
      });
      break;
    case 'Progress':
      useUpdaterStore.setState({
        status: 'downloading',
        downloadedBytes: update.downloadedBytes + event.data.chunkLength,
      });
      break;
    case 'Finished':
      useUpdaterStore.setState({ status: 'installing' });
      break;
  }
}

export const useUpdaterStore = create<UpdaterState>((set, get) => ({
  status: 'idle',
  pendingUpdate: null,
  error: null,
  downloadedBytes: 0,
  contentLength: null,
  promptDismissed: false,
  lastAttemptAt: 0,
  recoveryMessage: null,

  recoverInterruptedUpdate: async () => {
    const attempt = readAttempt();
    if (!attempt || !isTauri()) return;
    try {
      const version = await getVersion();
      if (version === attempt.from && version !== attempt.to) {
        set({ status: 'error', lastAttemptAt: Date.now(), recoveryMessage: `The update to ${attempt.to} did not finish. Your current version is still installed. Check for updates to retry.` });
      }
      writeAttempt(null);
    } catch { /* Keep the journal so the next startup can retry recovery. */ }
  },
  dismissRecovery: () => set({ recoveryMessage: null }),

  checkForUpdate: async (automatic = false) => {
    const current = get();
    if (['checking', 'downloading', 'installing', 'restart-required', 'available'].includes(current.status) &&
      (automatic || current.status !== 'available')) return;
    if (automatic && Date.now() - current.lastAttemptAt < 6 * 60 * 60 * 1000) return;
    if (!isTauri()) {
      set({
        status: 'unsupported',
        error: 'Update checks are available in the installed GCC desktop app.',
      });
      return;
    }

    set({ status: 'checking', error: null, recoveryMessage: null, promptDismissed: false, lastAttemptAt: Date.now(), pendingUpdate: null });
    try {
      if (current.pendingUpdate) await current.pendingUpdate.close().catch(() => {});
      if (!await invoke<boolean>('updater_is_configured')) {
        set({ status: 'unsupported', error: 'Signed updates are not configured in this build.' });
        return;
      }
      const update = await check();
      if (!update) {
        set({ status: 'up-to-date', pendingUpdate: null });
        return;
      }
      set({ status: 'available', pendingUpdate: update, promptDismissed: false });
    } catch (error) {
      set({ status: 'error', error: getErrorMessage(error) });
    }
  },

  installUpdate: async () => {
    const update = get().pendingUpdate;
    if (!update || get().status === 'downloading' || get().status === 'installing') return;

    set({ status: 'downloading', error: null, downloadedBytes: 0, contentLength: null });
    try {
      writeAttempt({ from: update.currentVersion, to: update.version });
      await update.downloadAndInstall(onDownloadEvent);
      set({ status: 'restart-required', pendingUpdate: null });
      await update.close().catch(() => {});
      await get().restartApp();
    } catch (error) {
      writeAttempt(null);
      set({ status: 'error', error: getErrorMessage(error) });
    }
  },

  restartApp: async () => {
    try {
      await relaunch();
    } catch (error) {
      set({ status: 'restart-required', error: `Update installed. Restart the launcher manually or retry: ${getErrorMessage(error)}` });
    }
  },

  remindMeLater: () => set({ promptDismissed: true }),
}));
