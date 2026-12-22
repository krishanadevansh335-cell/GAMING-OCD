import React, { useEffect, useState } from 'react';
import { Archive, FolderPlus, RotateCcw, Trash2 } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';

interface SaveFolderConfig {
  game_id: string;
  game_title: string;
  folder_path: string;
  source: string;
  auto_backup_on_exit: boolean;
  retention_count: number;
}

interface SaveBackupRecord {
  id: string;
  game_id: string;
  game_title: string;
  archive_path: string;
  archive_size_bytes: number;
  file_count: number;
  created_at_epoch_secs: number;
  reason: string;
  sha256: string;
}

interface SaveManagerState {
  backup_root: string;
  configs: SaveFolderConfig[];
  backups: SaveBackupRecord[];
  unsupported_note: string;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function formatTime(epochSecs: number): string {
  return new Date(epochSecs * 1000).toLocaleString();
}

export const SaveManager: React.FC = () => {
  const [state, setState] = useState<SaveManagerState | null>(null);
  const [title, setTitle] = useState('');
  const [folder, setFolder] = useState('');
  const [autoExit, setAutoExit] = useState(false);
  const [retention, setRetention] = useState(5);
  const [confirmRestore, setConfirmRestore] = useState<SaveBackupRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const refresh = async () => {
    if (!isTauri()) return;
    try {
      setState(await invoke<SaveManagerState>('get_save_manager_state'));
    } catch (e) {
      setError(String(e));
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  async function addFolder(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const next = await invoke<SaveManagerState>('register_save_folder', {
        gameId: '',
        gameTitle: title.trim(),
        folderPath: folder.trim(),
        autoBackupOnExit: autoExit,
        retentionCount: retention,
      });
      setState(next);
      setTitle('');
      setFolder('');
      setMessage('Save folder registered.');
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function backupNow(gameId: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const next = await invoke<SaveManagerState>('create_save_backup', { gameId });
      setState(next);
      setMessage('Compressed backup created and SHA-256 verified.');
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeFolder(gameId: string) {
    setBusy(true);
    setError('');
    try {
      setState(await invoke<SaveManagerState>('remove_save_folder', { gameId }));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function restoreConfirmed(backup: SaveBackupRecord) {
    setConfirmRestore(null);
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const next = await invoke<SaveManagerState>('restore_save_backup', { backupId: backup.id });
      setState(next);
      setMessage(`Restored "${backup.game_title}" backup. A safety backup of the previous folder was saved first.`);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  async function deleteBackup(backupId: string) {
    setBusy(true);
    setError('');
    try {
      setState(await invoke<SaveManagerState>('delete_save_backup', { backupId }));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!isTauri()) {
    return (
      <section className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-5 text-sm text-neutral-400">
        Save Manager is available in the desktop application.
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900/50 p-5">
      <div>
        <h3 className="flex items-center gap-2 font-bold text-white">
          <Archive className="h-4 w-4 text-cyan-400" /> Save Manager (Local backups)
        </h3>
        <p className="text-xs text-neutral-400">
          {state?.unsupported_note ?? 'Creates compressed, SHA-256 verified local save backups with path-traversal protection.'}
        </p>
        {state?.backup_root && <p className="mt-1 break-all text-xs text-neutral-500">Backup folder · {state.backup_root}</p>}
      </div>

      <form onSubmit={addFolder} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1.4fr_auto_auto] sm:items-end">
        <label className="text-xs text-neutral-400">
          Game title
          <input value={title} onChange={e => setTitle(e.target.value)} placeholder="e.g. Cyberpunk 2077" className="mt-1 block w-full rounded bg-neutral-950 p-2 text-sm text-neutral-100" />
        </label>
        <label className="text-xs text-neutral-400">
          Save folder path
          <input value={folder} onChange={e => setFolder(e.target.value)} placeholder="C:\Users\...\Saved Games\..." className="mt-1 block w-full rounded bg-neutral-950 p-2 text-sm text-neutral-100" />
        </label>
        <label className="text-xs text-neutral-400">
          Keep
          <input type="number" min={1} max={50} value={retention} onChange={e => setRetention(Number(e.target.value) || 5)} className="mt-1 block w-16 rounded bg-neutral-950 p-2 text-sm text-neutral-100" />
        </label>
        <button type="submit" disabled={busy || !title.trim() || !folder.trim()} className="flex items-center justify-center gap-1 rounded-lg border border-cyan-700 px-3 py-2 text-xs font-semibold text-cyan-300 disabled:opacity-40">
          <FolderPlus className="h-3.5 w-3.5" /> Add folder
        </button>
        <label className="flex items-center gap-2 text-xs text-neutral-400 sm:col-span-4">
          <input type="checkbox" checked={autoExit} onChange={e => setAutoExit(e.target.checked)} />
          Auto-backup after verified game exit
        </label>
      </form>

      {state && state.configs.length > 0 && (
        <div className="space-y-2 border-t border-neutral-800 pt-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Tracked save folders</h4>
          {state.configs.map(cfg => (
            <div key={cfg.game_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-950/60 p-3 text-xs">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-neutral-100">
                  {cfg.game_title} <span className="text-neutral-500">· {cfg.source} · keep {cfg.retention_count}{cfg.auto_backup_on_exit ? ' · auto-exit' : ''}</span>
                </p>
                <p className="break-all text-neutral-400">{cfg.folder_path}</p>
              </div>
              <div className="flex gap-2">
                <button disabled={busy} onClick={() => void backupNow(cfg.game_id)} className="rounded bg-cyan-400 px-3 py-1.5 font-bold text-neutral-950 disabled:opacity-40">
                  Back up now
                </button>
                <button disabled={busy} aria-label={`Remove ${cfg.game_title}`} onClick={() => void removeFolder(cfg.game_id)} className="rounded border border-neutral-700 p-1.5 text-neutral-400 hover:text-rose-300 disabled:opacity-40">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2 border-t border-neutral-800 pt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Backups</h4>
        {(!state || state.backups.length === 0) && <p className="text-xs text-neutral-500">No backups created yet.</p>}
        {state?.backups.map(b => (
          <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-950/60 p-3 text-xs">
            <div>
              <p className="font-semibold text-neutral-100">
                {b.game_title} · <span className="text-neutral-400">{b.reason}</span>
              </p>
              <p className="text-neutral-400">
                {formatTime(b.created_at_epoch_secs)} · {formatBytes(b.archive_size_bytes)} · {b.file_count} file{b.file_count === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex gap-2">
              <button disabled={busy} onClick={() => setConfirmRestore(b)} className="flex items-center gap-1 rounded border border-amber-700 px-2.5 py-1 text-amber-200 disabled:opacity-40">
                <RotateCcw className="h-3 w-3" /> Restore
              </button>
              <button disabled={busy} aria-label={`Delete backup ${b.id}`} onClick={() => void deleteBackup(b.id)} className="rounded border border-neutral-700 p-1 text-neutral-400 hover:text-rose-300 disabled:opacity-40">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {confirmRestore && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/65 p-4" role="presentation">
          <div role="dialog" aria-modal="true" className="max-w-md space-y-4 rounded-xl border border-neutral-700 bg-neutral-900 p-6 shadow-xl">
            <h4 className="text-lg font-bold text-white">Restore save backup?</h4>
            <p className="text-sm text-neutral-300">
              Restore <strong>{confirmRestore.game_title}</strong> from {formatTime(confirmRestore.created_at_epoch_secs)}?
              GCC will verify archive integrity and create a safety backup of your current save folder before replacing files.
            </p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmRestore(null)} className="rounded border border-neutral-700 px-3 py-1.5 text-sm text-neutral-200">Cancel</button>
              <button onClick={() => void restoreConfirmed(confirmRestore)} className="rounded bg-amber-400 px-3 py-1.5 text-sm font-bold text-neutral-950">Confirm restore</button>
            </div>
          </div>
        </div>
      )}

      {message && <p role="status" className="text-xs text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    </section>
  );
};
