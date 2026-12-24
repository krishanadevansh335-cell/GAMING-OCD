import { useEffect, useState } from 'react';
import { ExternalLink, Gamepad2, RefreshCw, ShieldCheck, ShieldQuestion } from 'lucide-react';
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

function statusPillClass(status: string): string {
  const s = status.toLowerCase();
  if (s.includes('native') || s.includes('platinum') || s.includes('gold')) return 'gcc-pill gcc-pill-emerald';
  if (s.includes('silver') || s.includes('bronze')) return 'gcc-pill gcc-pill-amber';
  if (s.includes('borked') || s.includes('unsupported') || s.includes('broken')) return 'gcc-pill gcc-pill-crimson';
  return 'gcc-pill gcc-pill-slate';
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
      setRecords(current => ({
        ...current,
        [id]: [record, ...(current[id] ?? []).filter(r => r.source !== record.source || r.platform !== record.platform)],
      }));
    } catch (error) {
      setErrors(current => ({ ...current, [id]: String(error) }));
    } finally {
      setLoading(current => current.filter(item => item !== id));
    }
  }

  const steamCount = games.filter(g => g.platform === 'Steam').length;
  const checkedCount = games.filter(g => (records[g.id]?.length ?? 0) > 0).length;

  return (
    <div className="gcc-content-page gcc-compatibility-page">
      <header className="gcc-page-header">
        <h2>Cross-OS Compatibility Matrix</h2>
        <p>Check community-reported Linux / Proton compatibility through ProtonDB for Steam games in your library.</p>
      </header>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="gcc-metric-tile">
          <span className="gcc-metric-label"><Gamepad2 size={14} className="text-emerald-400" /> Library titles</span>
          <strong className="gcc-metric-value">{games.length}</strong>
        </div>
        <div className="gcc-metric-tile">
          <span className="gcc-metric-label"><ShieldCheck size={14} className="text-emerald-400" /> Steam eligible</span>
          <strong className="gcc-metric-value">{steamCount}</strong>
        </div>
        <div className="gcc-metric-tile">
          <span className="gcc-metric-label"><ShieldQuestion size={14} className="text-amber-300" /> ProtonDB checked</span>
          <strong className="gcc-metric-value">{checkedCount}</strong>
        </div>
      </section>

      {!games.length ? (
        <div className="gcc-empty">
          <ShieldCheck size={28} className="text-neutral-500" />
          <h4>No games in your local library yet</h4>
          <p>Scan or add a game in the Game Launcher to inspect Windows and Linux compatibility reports.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {games.map(game => {
            const gameRecords = records[game.id] ?? [];
            const isChecking = loading.includes(game.id);
            return (
              <article key={game.id} className="gcc-card flex flex-wrap items-center justify-between gap-4 p-4">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="truncate text-base font-bold text-neutral-100">{game.title}</h4>
                    <span className="gcc-pill">{game.platform}</span>
                    <span className={`gcc-pill ${game.is_installed ? 'gcc-pill-emerald' : 'gcc-pill-slate'}`}>
                      Windows · {game.is_installed ? 'Installed' : 'Not installed'}
                    </span>
                  </div>

                  {gameRecords.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {gameRecords.map(record => (
                        <div key={record.platform + record.source} className="flex flex-wrap items-center gap-2 text-xs">
                          <span className={statusPillClass(record.status)}>
                            {record.platform} · {record.status}
                          </span>
                          {record.source_url && (
                            <button
                              className="inline-flex items-center gap-1 text-emerald-300 hover:underline"
                              onClick={() => void openUrl(record.source_url!).catch(error => setErrors(current => ({ ...current, [game.id]: String(error) })))}
                            >
                              {record.source} <ExternalLink size={12} />
                            </button>
                          )}
                          <span className="text-neutral-500">Checked {record.checked_at}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="gcc-pill gcc-pill-slate">Linux / Proton · Unknown</span>
                      {game.platform !== 'Steam' && (
                        <span className="text-neutral-500">No verified Steam ID for a ProtonDB lookup.</span>
                      )}
                    </div>
                  )}

                  {errors[game.id] && <p role="alert" className="gcc-alert gcc-alert-err">{errors[game.id]}</p>}
                </div>

                {game.platform === 'Steam' && (
                  <button
                    disabled={!isTauri() || isChecking}
                    onClick={() => void refresh(game.id)}
                    className="gcc-btn shrink-0"
                  >
                    <RefreshCw size={14} className={isChecking ? 'animate-spin' : ''} />
                    {isChecking ? 'Checking…' : 'Check ProtonDB'}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}

      <p className="text-xs text-neutral-500">
        Refreshing sends the Steam App ID to ProtonDB. Community ratings vary by hardware, game updates, and anti-cheat support.
      </p>
    </div>
  );
}
