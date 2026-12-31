import React, { useEffect, useState } from 'react';
import { RotateCcw, Sliders, Plus, CheckCircle2, AlertTriangle } from 'lucide-react';
import { invoke, isTauri } from '@tauri-apps/api/core';

interface PowerPlanOption { id: string; name: string }
interface GameModePreset {
  id: string;
  name: string;
  built_in: boolean;
  description: string;
  target_power_plan_id: string | null;
  process_suspension: boolean;
}
interface PresetChangePreview {
  setting: string;
  current_value: string | null;
  proposed_value: string | null;
  supported: boolean;
  reason: string | null;
}
interface PresetJournal {
  preset_id: string;
  preset_name: string;
  prior_power_plan_id: string | null;
  applied_power_plan_id: string | null;
  applied_at_epoch_secs: number;
}
interface GameModePresetsState {
  platform: string;
  active_power_plan: PowerPlanOption | null;
  available_power_plans: PowerPlanOption[];
  presets: GameModePreset[];
  active_preset_id: string | null;
  pending_recovery: PresetJournal | null;
  process_suspension_enabled: boolean;
  power_notes: string[];
}
interface PresetActionResult {
  applied: boolean;
  restored: boolean;
  message: string;
  warnings: string[];
  state: GameModePresetsState;
}

export const GameModePresets: React.FC = () => {
  const [state, setState] = useState<GameModePresetsState | null>(null);
  const [selectedId, setSelectedId] = useState<string>('gaming');
  const [preview, setPreview] = useState<PresetChangePreview[]>([]);
  const [customName, setCustomName] = useState('');
  const [customPlanId, setCustomPlanId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadState = async () => {
    if (!isTauri()) return;
    try {
      const next = await invoke<GameModePresetsState>('get_game_mode_presets_state');
      setState(next);
      if (next.available_power_plans.length > 0 && !customPlanId) setCustomPlanId(next.available_power_plans[0].id);
    } catch (e) { setError(String(e)); }
  };

  useEffect(() => { void loadState(); }, []);

  useEffect(() => {
    if (!isTauri() || !state?.presets.some(p => p.id === selectedId)) { setPreview([]); return; }
    invoke<PresetChangePreview[]>('preview_game_mode_preset', { presetId: selectedId })
      .then(setPreview)
      .catch(e => setError(String(e)));
  }, [selectedId, state]);

  async function applyPreset(id: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await invoke<PresetActionResult>('apply_game_mode_preset', { presetId: id });
      setState(result.state);
      setMessage(result.warnings.length ? `${result.message} ${result.warnings.join(' ')}` : result.message);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function restorePrevious() {
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await invoke<PresetActionResult>('restore_game_mode_preset');
      setState(result.state);
      setMessage(result.message);
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function createCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!customName.trim()) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const next = await invoke<GameModePresetsState>('save_custom_game_mode_preset', {
        name: customName.trim(),
        powerPlanId: customPlanId || null,
      });
      setState(next); setCustomName(''); setMessage('Custom preset saved.');
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  async function resetCustom() {
    setBusy(true); setError(''); setMessage('');
    try {
      const next = await invoke<GameModePresetsState>('reset_game_mode_presets');
      setState(next); setSelectedId('gaming'); setMessage('Custom presets cleared. Built-in Balanced and Gaming presets remain.');
    } catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  }

  if (!isTauri()) {
    return (
      <section className="gcc-card text-sm text-neutral-400">
        Game Mode presets are available in the desktop application.
      </section>
    );
  }

  const hasCustom = (state?.presets ?? []).some(p => !p.built_in);

  return (
    <section className="gcc-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-white">
            <Sliders className="h-4 w-4 text-emerald-400" /> Game Mode presets
          </h3>
          <p className="mt-0.5 text-xs text-neutral-400">
            Active plan: <span className="text-neutral-200">{state?.active_power_plan ? state.active_power_plan.name : 'Unknown / unavailable'}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="gcc-pill gcc-pill-amber">Process suspension disabled</span>
          {state?.pending_recovery && (
            <button disabled={busy} onClick={() => void restorePrevious()} className="gcc-btn gcc-btn-amber py-1.5 text-xs">
              <RotateCcw className="h-3.5 w-3.5" /> Restore previous plan
            </button>
          )}
        </div>
      </div>

      {state?.pending_recovery && (
        <div role="status" className="gcc-alert gcc-alert-warn">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Recovery journal found for preset <strong>{state.pending_recovery.preset_name}</strong>. Use <strong>Restore previous plan</strong> to revert, or Onyx restores it on exit.
          </p>
        </div>
      )}

      {state?.power_notes.map((note, idx) => <p key={idx} className="text-xs text-neutral-400">{note}</p>)}

      <div className="flex flex-wrap gap-2">
        {state?.presets.map(preset => {
          const isSelected = selectedId === preset.id;
          return (
            <button
              key={preset.id}
              onClick={() => setSelectedId(preset.id)}
              className={`gcc-btn ${isSelected ? 'gcc-btn-primary' : ''}`}
            >
              {preset.name}
              <span className="text-[11px] opacity-75">
                {preset.built_in ? 'Built-in' : 'Custom'}{state.active_preset_id === preset.id ? ' · Active' : ''}
              </span>
            </button>
          );
        })}
      </div>

      {preview.length > 0 && (
        <div className="gcc-card-subtle space-y-2.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-neutral-400">Proposed changes</p>
          {preview.map(item => (
            <div key={item.setting} className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-semibold text-neutral-200">{item.setting}:</span>{' '}
                <span className="text-neutral-400">{item.current_value ?? '—'}</span>
                {' → '}
                <span className="text-neutral-100">{item.proposed_value ?? 'Unavailable'}</span>
                {item.reason && <span className="ml-2 text-neutral-500">({item.reason})</span>}
              </div>
              <span className={`gcc-pill ${item.supported ? 'gcc-pill-emerald' : 'gcc-pill-slate'}`}>
                {item.supported && <CheckCircle2 className="h-3 w-3" />}
                {item.supported ? 'Supported' : 'Not applied'}
              </span>
            </div>
          ))}
          <div className="flex flex-wrap gap-2 pt-2">
            <button disabled={busy || !selectedId} onClick={() => void applyPreset(selectedId)} className="gcc-btn gcc-btn-primary py-1.5 text-xs">
              Apply preset
            </button>
            <button disabled={busy || !state?.pending_recovery} onClick={() => void restorePrevious()} className="gcc-btn py-1.5 text-xs">
              Restore previous
            </button>
          </div>
        </div>
      )}

      <form onSubmit={createCustom} className="flex flex-wrap items-end gap-2.5 border-t border-neutral-800/80 pt-3">
        <label className="space-y-1 text-xs text-neutral-400">
          Custom preset name
          <input value={customName} onChange={e => setCustomName(e.target.value)} placeholder="e.g. Quiet RPG" className="gcc-control min-w-[180px]" />
        </label>
        <label className="space-y-1 text-xs text-neutral-400">
          Power plan
          <select value={customPlanId} onChange={e => setCustomPlanId(e.target.value)} className="gcc-control min-w-[180px]">
            <option value="">Leave unchanged</option>
            {state?.available_power_plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
          </select>
        </label>
        <button type="submit" disabled={busy || !customName.trim()} className="gcc-btn">
          <Plus className="h-3.5 w-3.5" /> Save custom
        </button>
        {hasCustom && (
          <button type="button" disabled={busy} onClick={() => void resetCustom()} className="gcc-btn">
            Reset custom
          </button>
        )}
      </form>

      {message && <p role="status" className="gcc-alert gcc-alert-ok">{message}</p>}
      {error && <p role="alert" className="gcc-alert gcc-alert-err">{error}</p>}
    </section>
  );
};
