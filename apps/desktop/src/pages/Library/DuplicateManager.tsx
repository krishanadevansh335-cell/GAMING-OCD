import { useCallback, useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import type { Game } from '../../types/game';
import { duplicateCandidates } from '../../services/duplicateGames.mjs';

export function DuplicateManager({ games, onChanged }: { games: Game[]; onChanged: () => Promise<void> }) {
  const [hidden, setHidden] = useState<Game[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const loadHidden = useCallback(async () => {
    setHidden(await invoke<Game[]>('list_hidden_games'));
  }, []);
  useEffect(() => { void loadHidden().catch(e => setError(String(e))); }, [loadHidden]);
  async function change(id: string, hide: boolean) {
    setBusy(true);
    setError('');
    try {
      await invoke('set_game_hidden', { id, hidden: hide });
      await Promise.all([loadHidden(), onChanged()]);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }
  const groups = duplicateCandidates(games);
  return <section className="gcc-card space-y-3" aria-label="Duplicate game management">
    <h3 className="text-base font-bold text-white">Duplicate management</h3>
    <p className="text-xs text-neutral-400">Matching titles are suggestions. Hide an extra entry to keep its sessions and collections intact.</p>
    {error && <p role="alert" className="gcc-alert gcc-alert-err">{error}</p>}
    {!groups.length && <p className="text-sm text-neutral-400">No matching titles in the visible library.</p>}
    {groups.map(group => <div key={group.map(g => g.id).join(':')} className="gcc-card-subtle space-y-2">
      <h4 className="font-semibold text-white">{group[0].title}</h4>
      {group.map(game => <div key={game.id} className="flex items-center justify-between gap-3 text-sm">
        <span className="min-w-0 break-all text-neutral-300">{game.platform} · {game.provider_game_id.external_id}</span>
        <button className="gcc-btn shrink-0" disabled={busy} onClick={() => void change(game.id, true)}>Hide</button>
      </div>)}
    </div>)}
    {hidden.length > 0 && <div className="space-y-2">
      <h4 className="text-sm font-semibold text-white">Hidden games</h4>
      {hidden.map(game => <div key={game.id} className="flex items-center justify-between gap-3 text-sm">
        <span className="text-neutral-300">{game.title} · {game.platform}</span>
        <button className="gcc-btn" disabled={busy} onClick={() => void change(game.id, false)}>Restore</button>
      </div>)}
    </div>}
  </section>;
}
