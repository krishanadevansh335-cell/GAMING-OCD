import { useState } from 'react';
import { FolderOpen, Plus, Trash2, X } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import { Game, GameCollection } from '../../types/game';

export function CollectionManager({ games, collections, onChanged, onClose }: {
  games: Game[]; collections: GameCollection[]; onChanged: () => Promise<void>; onClose: () => void;
}) {
  const [id, setId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function select(collection?: GameCollection) {
    setId(collection?.id ?? null);
    setName(collection?.name ?? '');
    setMembers(collection?.game_ids ?? []);
    setQuery('');
    setMessage(null);
    setConfirmDelete(false);
  }

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const savedId = await invoke<number>('save_game_collection', { id, name, gameIds: members });
      setId(savedId);
      await onChanged();
      setMessage({ text: 'Collection saved.' });
    } catch (error) { setMessage({ text: String(error), error: true }); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (id === null) return;
    setBusy(true);
    setMessage(null);
    try {
      await invoke('delete_game_collection', { id });
      await onChanged();
      select();
      setMessage({ text: 'Collection deleted.' });
    } catch (error) { setMessage({ text: String(error), error: true }); }
    finally { setBusy(false); }
  }

  const filteredGames = games.filter(g => g.title.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <section aria-label="Manage collections" className="gcc-card space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-neutral-800/80 pb-3">
        <h2 className="flex items-center gap-2 text-base font-bold text-white">
          <FolderOpen size={17} className="text-emerald-400" /> Manage collections
        </h2>
        <button className="gcc-btn px-2.5 py-1.5 text-xs" onClick={onClose} aria-label="Close collections manager">
          <X size={14} /> Close
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        <button className={`gcc-btn py-1.5 text-xs ${id === null ? 'gcc-btn-primary' : ''}`} onClick={() => select()}>
          <Plus size={13} /> New collection
        </button>
        {collections.map(c => (
          <button key={c.id} className={`gcc-btn py-1.5 text-xs ${id === c.id ? 'gcc-btn-primary' : ''}`} onClick={() => select(c)}>
            {c.name} <span className="opacity-70">({c.game_ids.length})</span>
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1 text-xs font-medium text-neutral-300">
          Collection name
          <input className="gcc-control" maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Weekend Co-op" />
        </label>
        <label className="space-y-1 text-xs font-medium text-neutral-300">
          Find games
          <input className="gcc-control" value={query} onChange={e => setQuery(e.target.value)} placeholder="Filter library…" />
        </label>
      </div>

      <div className="gcc-card-subtle max-h-56 space-y-1.5 overflow-y-auto">
        {filteredGames.length === 0 ? (
          <p className="py-4 text-center text-xs text-neutral-500">No matching games in your library.</p>
        ) : (
          filteredGames.map(g => (
            <label key={g.id} className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs text-neutral-200 hover:bg-white/5">
              <span className="flex items-center gap-2.5 truncate">
                <input
                  type="checkbox"
                  checked={members.includes(g.id)}
                  onChange={e => setMembers(old => e.target.checked ? [...old, g.id] : old.filter(member => member !== g.id))}
                />
                <span className="truncate">{g.title}</span>
              </span>
              <span className="gcc-pill">{g.platform}</span>
            </label>
          ))
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button className="gcc-btn gcc-btn-primary" disabled={busy || !name.trim()} onClick={() => void save()}>
          Save collection
        </button>
        {id !== null && (confirmDelete ? (
          <>
            <button className="gcc-btn gcc-btn-danger" disabled={busy} onClick={() => void remove()}>Confirm delete</button>
            <button className="gcc-btn" onClick={() => setConfirmDelete(false)}>Cancel</button>
          </>
        ) : (
          <button className="gcc-btn gcc-btn-danger" onClick={() => setConfirmDelete(true)}>
            <Trash2 size={14} /> Delete collection
          </button>
        ))}
      </div>

      {message && <p role="status" className={`gcc-alert ${message.error ? 'gcc-alert-err' : 'gcc-alert-ok'}`}>{message.text}</p>}
    </section>
  );
}
