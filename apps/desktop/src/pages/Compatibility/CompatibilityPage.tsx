import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useGameStore } from '../../stores/useGameStore';

interface CompatibilityRecord {
  game_id: string;
  platform: string;
  status: string;
  source: string;
  source_url: string | null;
  checked_at: string;
}

export function CompatibilityPage() {
  const games = useGameStore(state => state.games);
  const [records, setRecords] = useState<Record<string, CompatibilityRecord[]>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState<string[]>([]);

  useEffect(() => {
    if (!isTauri()) return;
    let cancelled = false;
    for (const game of games) {
      invoke<CompatibilityRecord[]>('get_game_compatibility', { id: game.id })
        .then(rows => { if (!cancelled) setRecords(current => ({ ...current, [game.id]: rows })); })
        .catch(error => { if (!cancelled) setErrors(current => ({ ...current, [game.id]: String(error) })); });
    }
    return () => { cancelled = true; };
  }, [games]);

  async function refresh(id: string) {
    setLoading(current => [...current, id]);
    setErrors(current => ({ ...current, [id]: '' }));
    try {
      const record = await invoke<CompatibilityRecord>('refresh_game_compatibility', { id });
      setRecords(current => ({ ...current, [id]: [record, ...(current[id] ?? []).filter(r => r.source !== record.source || r.platform !== record.platform)] }));
    } catch (error) {
      setErrors(current => ({ ...current, [id]: String(error) }));
    } finally {
      setLoading(current => current.filter(item => item !== id));
    }
  }

  return <div className="gcc-content-page gcc-compatibility-page">
    <header className="gcc-page-header">
      <h2 className="text-2xl font-bold tracking-tight text-white">Cross-OS Compatibility Matrix</h2>
      <p className="text-sm text-neutral-400">Check community-reported Linux compatibility through ProtonDB for Steam games.</p>
    </header>
    <div className="space-y-3">
      {games.map(game => <article key={game.id} className="space-y-2 rounded-xl border border-neutral-800 bg-neutral-900/40 p-4">
        <h4 className="font-semibold text-neutral-200">{game.title}</h4>
        <p className="text-xs text-neutral-400">Windows · {game.is_installed ? 'Installed locally' : 'Installation not detected'}</p>
        {(records[game.id] ?? []).map(record => <div key={record.platform + record.source} className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-neutral-300">{record.platform} · {record.status}</span>
          {record.source_url && <button className="text-cyan-300 underline" onClick={() => void openUrl(record.source_url!).catch(error => setErrors(current => ({ ...current, [game.id]: String(error) })))}>{record.source}</button>}
          <span className="text-xs text-neutral-500">Checked {record.checked_at}</span>
        </div>)}
        {!records[game.id]?.length && <p className="text-xs text-neutral-400">Linux / Proton · Unknown</p>}
        {game.platform === 'Steam' ? <button disabled={!isTauri() || loading.includes(game.id)} onClick={() => void refresh(game.id)}
          className="rounded-lg border border-neutral-700 px-3 py-1 text-sm text-cyan-300 disabled:opacity-50">
          {loading.includes(game.id) ? 'Checking…' : 'Refresh from ProtonDB'}
        </button> : <p className="text-xs text-neutral-500">No verified Steam ID for a ProtonDB lookup.</p>}
        {errors[game.id] && <p role="alert" className="text-sm text-rose-300">{errors[game.id]}</p>}
      </article>)}
      {!games.length && <p className="text-neutral-400">No games in the local library yet.</p>}
    </div>
    <p className="text-xs text-neutral-500">Refreshing sends the Steam app ID to ProtonDB. Community ratings can vary by hardware, game version and anti-cheat support.</p>
  </div>;
}
