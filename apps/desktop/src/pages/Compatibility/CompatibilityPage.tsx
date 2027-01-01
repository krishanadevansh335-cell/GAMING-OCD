import { useEffect, useState } from 'react';
import { ExternalLink, Gamepad2, RefreshCw, ShieldCheck, ShieldQuestion, Sparkles } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useGameStore } from '../../stores/useGameStore';
import { PanelState } from '../../components/PanelState';
import { ShimmerButton, SpotlightCard } from '../../components/motion';
import { CompatibilityEvidence, compatibilityAdvice, type CompatibilityRecord } from './CompatibilityEvidence';
import './CompatibilityPage.css';

function tierColorFor(status?: string): string {
  if (!status) return '#94a3b8';
  const s = status.toLowerCase();
  if (s.includes('native') || s.includes('platinum')) return '#34d399';
  if (s.includes('gold')) return '#ffd166';
  if (s.includes('silver') || s.includes('bronze')) return '#fb923c';
  if (s.includes('borked') || s.includes('unsupported') || s.includes('broken')) return '#ff5d73';
  return '#a78bfa';
}

export function CompatibilityPage({ embedded = false }: { embedded?: boolean }) {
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
  const checkedPercent = steamCount > 0 ? Math.min(100, Math.round((checkedCount / steamCount) * 100)) : 0;

  return (
    <div className="gcc-content-page gcc-compatibility-page gcc-compat-page">
      <header className="gcc-compat-header">
        <div>
          <span className="gcc-compat-kicker"><Sparkles size={12} /> Cross-OS readiness</span>
          <h2 className="text-xl font-extrabold tracking-tight text-[#fff8f0] md:text-2xl">
            {embedded ? 'Game compatibility' : 'Cross-OS Compatibility Matrix'}
          </h2>
          <p className="mt-1 text-sm text-[#d4beb2]">
            Community-reported Linux / Proton compatibility via ProtonDB for Steam games in your library.
          </p>
        </div>
      </header>

      <section className="gcc-compat-stats" aria-label="Compatibility summary">
        <SpotlightCard className="gcc-compat-stat" spotColor="rgba(255, 118, 134, 0.16)" style={{ '--compat-accent': '#ff6b7a' } as React.CSSProperties}>
          <span className="gcc-compat-stat-label"><Gamepad2 size={14} className="text-[#ff8a96]" /> Library titles</span>
          <strong className="gcc-compat-stat-value">{games.length}</strong>
        </SpotlightCard>
        <SpotlightCard className="gcc-compat-stat" spotColor="rgba(52, 211, 153, 0.16)" style={{ '--compat-accent': '#34d399' } as React.CSSProperties}>
          <span className="gcc-compat-stat-label"><ShieldCheck size={14} className="text-emerald-300" /> Steam eligible</span>
          <strong className="gcc-compat-stat-value">{steamCount}</strong>
        </SpotlightCard>
        <SpotlightCard className="gcc-compat-stat" spotColor="rgba(255, 209, 102, 0.16)" style={{ '--compat-accent': '#ffd166' } as React.CSSProperties}>
          <span className="gcc-compat-stat-label"><ShieldQuestion size={14} className="text-[#ffd166]" /> ProtonDB checked</span>
          <strong className="gcc-compat-stat-value">{checkedCount} <small className="text-xs font-semibold text-[#d4beb2]">({checkedPercent}%)</small></strong>
          <div className="gcc-compat-meter" aria-hidden="true">
            <i style={{ width: `${checkedPercent}%` }} />
          </div>
        </SpotlightCard>
      </section>

      {!games.length ? (
        !embedded && <PanelState icon={ShieldCheck} title="No games in your local library yet"
          description="Scan or add a game in the Game Launcher to inspect Windows and Linux compatibility reports."
          action={<button className="gcc-btn" onClick={() => useGameStore.getState().setActiveTab('library')}>Open Game Launcher</button>} />
      ) : (
        <div className="gcc-compat-grid">
          {games.map((game, index) => {
            const gameRecords = records[game.id] ?? [];
            const isChecking = loading.includes(game.id);
            const advice = compatibilityAdvice(gameRecords);
            const primaryStatus = gameRecords.find(r => r.source === 'ProtonDB')?.status;
            const tierColor = tierColorFor(primaryStatus);
            return (
              <SpotlightCard
                as="article"
                key={game.id}
                className="gcc-compat-card"
                spotColor="rgba(255, 224, 218, 0.12)"
                spotSize={240}
                style={{
                  '--tier-color': tierColor,
                  '--compat-index': Math.min(index, 10),
                } as React.CSSProperties}
              >
                <div className="gcc-compat-card-top">
                  <span className="gcc-compat-monogram" aria-hidden="true">
                    {game.title.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h4 className="gcc-compat-title" title={game.title}>{game.title}</h4>
                    <div className="gcc-compat-badges">
                      <span className="gcc-pill">{game.platform}</span>
                      <span className={`gcc-pill ${game.is_installed ? 'gcc-pill-emerald' : 'gcc-pill-slate'}`}>
                        Windows · {game.is_installed ? 'Installed' : 'Not installed'}
                      </span>
                    </div>
                  </div>
                </div>

                {gameRecords.length > 0 ? (
                  <div className="space-y-1.5">
                    {gameRecords.map(record => (
                      <div key={record.platform + record.source} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="gcc-compat-tier">
                          <i aria-hidden="true" />
                          {record.platform} · {record.status}
                        </span>
                        {record.source_url && (
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 text-[#ffd166] transition hover:text-white hover:underline"
                            onClick={() => void openUrl(record.source_url!).catch(error => setErrors(current => ({ ...current, [game.id]: String(error) })))}
                          >
                            {record.source} <ExternalLink size={12} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="gcc-compat-tier">
                      <i aria-hidden="true" />
                      Linux / Proton · Unknown
                    </span>
                    {game.platform !== 'Steam' && (
                      <span className="text-[#bca69b]">No verified Steam ID for lookup</span>
                    )}
                  </div>
                )}

                {errors[game.id] && <p role="alert" className="gcc-alert gcc-alert-err">{errors[game.id]}</p>}

                <div className="space-y-1 text-xs text-[#d4beb2]">
                  <p>{advice.os}</p>
                  <p>Proton version · {advice.version ?? 'No reviewed version'}</p>
                </div>
                {game.platform === 'Steam' && <CompatibilityEvidence id={game.id} onSaved={record => {
                  setRecords(current => ({
                    ...current,
                    [game.id]: [record, ...(current[game.id] ?? []).filter(r => r.source !== record.source || r.platform !== record.platform)],
                  }));
                }} />}

                <div className="gcc-compat-card-foot">
                  <span className="text-[11px] text-[#bca69b]">
                    {gameRecords[0] ? `Checked ${gameRecords[0].checked_at}` : 'Not checked yet'}
                  </span>
                  {game.platform === 'Steam' && (
                    <ShimmerButton
                      disabled={!isTauri() || isChecking}
                      onClick={() => void refresh(game.id)}
                      className="gcc-compat-check-btn shrink-0"
                    >
                      <RefreshCw size={13} className={isChecking ? 'animate-spin' : ''} />
                      {isChecking ? 'Checking…' : 'Check ProtonDB'}
                    </ShimmerButton>
                  )}
                </div>
              </SpotlightCard>
            );
          })}
        </div>
      )}

      <p className="text-xs text-[#bca69b]">
        Refreshing sends the Steam App ID to ProtonDB. Community ratings vary by hardware, game updates, and anti-cheat support.
      </p>
    </div>
  );
}
