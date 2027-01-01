import { useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';

export interface CompatibilityRecord {
  game_id: string;
  platform: string;
  status: string;
  source: string;
  source_url: string | null;
  checked_at: string;
}

export function compatibilityAdvice(records: CompatibilityRecord[]) {
  const windows = records.find(r => r.platform === 'Platform evidence' && r.status === 'Windows required');
  const tier = records.find(r => r.source === 'ProtonDB' && r.platform === 'Linux / Proton');
  const version = records.find(r => r.platform === 'Proton version');
  if (windows) return { os: 'Windows recommended · reviewed evidence', version: version?.status };
  if (tier && ['Native', 'Platinum', 'Gold'].includes(tier.status))
    return { os: 'Linux / Proton is worth trying · community reports', version: version?.status };
  return { os: 'OS recommendation unavailable · more evidence needed', version: version?.status };
}

export function CompatibilityEvidence({ id, onSaved }: {
  id: string;
  onSaved: (record: CompatibilityRecord) => void;
}) {
  const [kind, setKind] = useState('proton_version');
  const [value, setValue] = useState('');
  const [url, setUrl] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  return <details className="space-y-2">
    <summary className="cursor-pointer text-xs text-[#ffd166]">Add reviewed report evidence</summary>
    <form className="mt-2 grid gap-2" onSubmit={async event => {
      event.preventDefault();
      if (!reviewed || !isTauri()) return;
      setBusy(true);
      try {
        const normalized = kind === 'windows_only' ? 'Windows required' : value;
        const record = await invoke<CompatibilityRecord>('save_compatibility_evidence', {
          id, kind, value: normalized, sourceUrl: url,
        });
        onSaved(record);
        setNotice('Reviewed evidence saved.');
        setReviewed(false);
      } catch (error) { setNotice(String(error)); }
      finally { setBusy(false); }
    }}>
      <select aria-label="Evidence type" className="gcc-control" value={kind} onChange={e => {
        setKind(e.target.value); setValue(''); setReviewed(false);
      }}>
        <option value="proton_version">Proton version</option>
        <option value="windows_only">Windows required</option>
        <option value="anticheat">Anti-cheat compatibility</option>
      </select>
      {kind === 'proton_version' && <input className="gcc-control" aria-label="Reported Proton version"
        placeholder="Proton version from report" required maxLength={80} value={value} onChange={e => setValue(e.target.value)} />}
      {kind === 'anticheat' && <select className="gcc-control" aria-label="Reported compatibility" required value={value} onChange={e => setValue(e.target.value)}>
        <option value="">Select report result</option><option>Supported</option><option>Unsupported</option><option>Unknown</option>
      </select>}
      <input className="gcc-control" type="url" aria-label="ProtonDB report URL" placeholder="https://www.protondb.com/app/…" required value={url} onChange={e => setUrl(e.target.value)} />
      <label className="flex gap-2 text-xs"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} required />
        I reviewed this report and the evidence applies to this game.</label>
      <button className="gcc-btn" disabled={!reviewed || busy || !isTauri()}>Save evidence</button>
      {notice && <p role="status" className="text-xs">{notice}</p>}
    </form>
  </details>;
}
