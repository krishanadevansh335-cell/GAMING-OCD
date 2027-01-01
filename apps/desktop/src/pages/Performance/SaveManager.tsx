import { AppDialog } from '../../components/dialogs/AppDialog';
import React, { useEffect, useState } from 'react';
import { Archive, FolderPlus, RotateCcw, Trash2 } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { PanelState } from '../../components/PanelState';
import { useGameStore } from '../../stores/useGameStore';

interface SaveFolderConfig {
  game_id: string;
  game_title: string;
  folder_path: string;
  source: string;
  auto_backup_on_exit: boolean;
  auto_backup_before_launch: boolean;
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
  const games = useGameStore(s => s.games);
  const [state, setState] = useState<SaveManagerState | null>(null);
  const [title, setTitle] = useState('');
  const [folder, setFolder] = useState('');
  const [autoExit, setAutoExit] = useState(false);
  const [autoLaunch, setAutoLaunch] = useState(false);
  const [selectedGame, setSelectedGame] = useState('');
  const [linking, setLinking] = useState<string | null>(null);
  const [linkGame, setLinkGame] = useState('');
  const [retention, setRetention] = useState(5);
  const [confirmRestore, setConfirmRestore] = useState<SaveBackupRecord | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SaveBackupRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const refresh = async () => {
    if (!isTauri()) return;
    try { setState(await invoke<SaveManagerState>('get_save_manager_state')); }
    catch (e) { setError(String(e)); }
  };

  useEffect(() => { void refresh(); }, []);

  async function addFolder(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(''); setMessage('');
    try {
      const next = await invoke<SaveManagerState>('register_save_folder', {
        gameId: selectedGame,
        gameTitle: games.find(g => g.id === selectedGame)?.title ?? title.trim(),
        folderPath: folder.trim(),
        autoBackupOnExit: autoExit,
        autoBackupBeforeLaunch: autoLaunch,
        retentionCount: retention,
      });
      setState(next); setTitle(''); setFolder(''); setSelectedGame(''); setAutoLaunch(false); setAutoExit(false); setMessage('Save folder registered.');
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function updateProtection(cfg: SaveFolderConfig, before: boolean, after: boolean, keep = cfg.retention_count) {
    setBusy(true); setError(''); setMessage('');
    try {
      setState(await invoke<SaveManagerState>('set_save_protection', {
        gameId: cfg.game_id, beforeLaunch: before, afterExit: after, retentionCount: keep,
      }));
      setMessage('Save protection updated.');
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function linkFolder(oldId: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      setState(await invoke<SaveManagerState>('link_save_folder', { oldId, gameId: linkGame }));
      setLinking(null); setLinkGame(''); setMessage('Save folder linked to the library game.');
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function backupNow(gameId: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      setState(await invoke<SaveManagerState>('create_save_backup', { gameId }));
      setMessage('Compressed backup created and SHA-256 verified.');
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function removeFolder(gameId: string) {
    setBusy(true); setError('');
    try { setState(await invoke<SaveManagerState>('remove_save_folder', { gameId })); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function restoreConfirmed(backup: SaveBackupRecord) {
    setConfirmRestore(null); setBusy(true); setError(''); setMessage('');
    try {
      setState(await invoke<SaveManagerState>('restore_save_backup', { backupId: backup.id }));
      setMessage(`Restored "${backup.game_title}" backup. A safety backup was saved if the previous folder existed.`);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function deleteBackup(backupId: string) {
    setConfirmDelete(null);
    setBusy(true); setError('');
    try { setState(await invoke<SaveManagerState>('delete_save_backup', { backupId })); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  if (!isTauri()) {
    return <section className="gcc-card text-sm text-neutral-400">Save Manager is available in the desktop application.</section>;
  }

  return (
    <section className="gcc-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-white">
            <Archive className="h-4 w-4 text-emerald-400" /> Save Manager
          </h3>
          <p className="mt-0.5 text-xs text-neutral-400">
            {state?.unsupported_note ?? 'Creates compressed, SHA-256 verified local save backups with path-traversal protection.'}
          </p>
        </div>
        <span className="gcc-pill gcc-pill-emerald">Local · SHA-256</span>
      </div>

      {state?.backup_root && <p className="break-all font-mono text-[11px] text-neutral-500">Backup root · {state.backup_root}</p>}

      <form onSubmit={addFolder} className="gcc-card-subtle grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_1.4fr_auto_auto] sm:items-end">
        <label className="space-y-1 text-xs text-neutral-400 sm:col-span-4">
          Library game
          <select className="gcc-control" value={selectedGame} onChange={e => { setSelectedGame(e.target.value); setAutoLaunch(false); setAutoExit(false); }}>
            <option value="">Manual folder only</option>
            {games.filter(g => !state?.configs.some(c => c.game_id === g.id)).map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
          </select>
        </label>
        <label className="space-y-1 text-xs text-neutral-400">
          Game title
          <input value={games.find(g => g.id === selectedGame)?.title ?? title} disabled={!!selectedGame} onChange={e => setTitle(e.target.value)} placeholder="e.g. Cyberpunk 2077" className="gcc-control" />
        </label>
        <label className="space-y-1 text-xs text-neutral-400">
          Save folder path
          <input value={folder} onChange={e => setFolder(e.target.value)} placeholder="C:\Users\...\Saved Games\..." className="gcc-control font-mono text-xs" />
        </label>
        <label className="space-y-1 text-xs text-neutral-400">
          Keep
          <input type="number" min={1} max={50} value={retention} onChange={e => setRetention(Number(e.target.value) || 5)} className="gcc-control w-20" />
        </label>
        <button type="submit" disabled={busy || (!selectedGame && !title.trim()) || !folder.trim()} className="gcc-btn gcc-btn-primary">
          <FolderPlus className="h-3.5 w-3.5" /> Add folder
        </button>
        <label className="flex items-center gap-2 text-xs text-neutral-400 sm:col-span-4">
          <input type="checkbox" disabled={!selectedGame} checked={autoLaunch} onChange={e => setAutoLaunch(e.target.checked)} />
          Auto-backup before launch
        </label>
        <label className="flex items-center gap-2 text-xs text-neutral-400 sm:col-span-4">
          <input type="checkbox" disabled={!selectedGame} checked={autoExit} onChange={e => setAutoExit(e.target.checked)} />
          Auto-backup after verified game exit
        </label>
      </form>

      {state && state.configs.length > 0 && (
        <div className="space-y-2 border-t border-neutral-800/80 pt-3">
          <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Tracked save folders</h4>
          {state.configs.map(cfg => (
            <div key={cfg.game_id} className="gcc-card-subtle flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-neutral-100">{cfg.game_title}</p>
                  <span className="gcc-pill">{cfg.source}</span>
                  <span className="gcc-pill">Keep {cfg.retention_count}</span>
                  {cfg.auto_backup_on_exit && <span className="gcc-pill gcc-pill-emerald">Auto on exit</span>}
                  {cfg.auto_backup_before_launch && <span className="gcc-pill gcc-pill-emerald">Auto before launch</span>}
                </div>
                <p className="break-all font-mono text-[11px] text-neutral-500">{cfg.folder_path}</p>
                {cfg.game_id.startsWith('manual-') ? <div className="flex flex-wrap gap-2">
                  <select aria-label={`Link ${cfg.game_title} to a library game`} className="gcc-control text-xs" value={linking === cfg.game_id ? linkGame : ''}
                    onChange={e => { setLinking(cfg.game_id); setLinkGame(e.target.value); }}>
                    <option value="">Link to library game</option>
                    {games.filter(g => !state.configs.some(c => c.game_id === g.id)).map(g => <option key={g.id} value={g.id}>{g.title}</option>)}
                  </select>
                  <button disabled={busy || linking !== cfg.game_id || !linkGame} className="gcc-btn text-xs" onClick={() => void linkFolder(cfg.game_id)}>Link</button>
                </div> : <div className="flex flex-wrap gap-3 text-xs text-neutral-300">
                  <label className="flex items-center gap-1.5"><input type="checkbox" disabled={busy} checked={cfg.auto_backup_before_launch}
                    onChange={e => void updateProtection(cfg, e.target.checked, cfg.auto_backup_on_exit)} /> Before launch</label>
                  <label className="flex items-center gap-1.5"><input type="checkbox" disabled={busy} checked={cfg.auto_backup_on_exit}
                    onChange={e => void updateProtection(cfg, cfg.auto_backup_before_launch, e.target.checked)} /> After exit</label>
                  <label className="flex items-center gap-1.5">Keep
                    <select aria-label={`Backups to keep for ${cfg.game_title}`} disabled={busy} className="gcc-control w-16 py-1" value={cfg.retention_count}
                      onChange={e => void updateProtection(cfg, cfg.auto_backup_before_launch, cfg.auto_backup_on_exit, Number(e.target.value))}>
                      {Array.from({ length: 50 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                </div>}
              </div>
              <div className="flex gap-2">
                <button disabled={busy} onClick={() => void backupNow(cfg.game_id)} className="gcc-btn gcc-btn-primary py-1.5 text-xs">
                  Back up now
                </button>
                <button disabled={busy} aria-label={`Remove ${cfg.game_title}`} onClick={() => void removeFolder(cfg.game_id)} className="gcc-btn gcc-btn-danger px-2.5 py-1.5">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2 border-t border-neutral-800/80 pt-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Backups</h4>
        {(!state || state.backups.length === 0) ? (
          <PanelState icon={Archive} title="No backups created yet" description="Configure a save folder, then create a backup to keep a recoverable copy." />
        ) : (
          state.backups.map(b => (
            <div key={b.id} className="gcc-card-subtle flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-neutral-100">{b.game_title}</p>
                  <span className={`gcc-pill ${b.reason === 'safety-pre-restore' ? 'gcc-pill-amber' : 'gcc-pill-slate'}`}>{b.reason}</span>
                </div>
                <p className="text-xs text-neutral-400">
                  {formatTime(b.created_at_epoch_secs)} · {formatBytes(b.archive_size_bytes)} · {b.file_count} file{b.file_count === 1 ? '' : 's'}
                </p>
              </div>
              <div className="flex gap-2">
                <button disabled={busy} onClick={() => setConfirmRestore(b)} className="gcc-btn gcc-btn-amber py-1.5 text-xs">
                  <RotateCcw className="h-3 w-3" /> Restore
                </button>
                <button disabled={busy} aria-label={`Delete backup ${b.id}`} onClick={() => setConfirmDelete(b)} className="gcc-btn gcc-btn-danger px-2.5 py-1.5">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {confirmRestore && (
        <AppDialog title="Restore save backup?" onCancel={() => setConfirmRestore(null)}>
            <p className="text-sm text-neutral-300">
              Restore <strong>{confirmRestore.game_title}</strong> from {formatTime(confirmRestore.created_at_epoch_secs)}?
              Close the game first. Onyx will verify the archive and back up the current save folder if it exists before restoring files.
            </p>
            <div className="gcc-dialog-actions">
              <button onClick={() => setConfirmRestore(null)} className="gcc-btn">Cancel</button>
              <button onClick={() => void restoreConfirmed(confirmRestore)} className="gcc-btn gcc-btn-amber">Confirm restore</button>
            </div>
        </AppDialog>
      )}

      {confirmDelete && (
        <AppDialog title="Delete save backup?" onCancel={() => setConfirmDelete(null)}>
          <p className="text-sm text-neutral-300">Permanently delete the {confirmDelete.game_title} backup from {formatTime(confirmDelete.created_at_epoch_secs)}?</p>
          <div className="gcc-dialog-actions">
            <button onClick={() => setConfirmDelete(null)} className="gcc-btn">Cancel</button>
            <button onClick={() => void deleteBackup(confirmDelete.id)} className="gcc-btn gcc-btn-danger">Delete backup</button>
          </div>
        </AppDialog>
      )}

      {message && <p role="status" className="gcc-alert gcc-alert-ok">{message}</p>}
      {error && <p role="alert" className="gcc-alert gcc-alert-err">{error}</p>}
    </section>
  );
};
