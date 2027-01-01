import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { BatteryCharging, Thermometer } from 'lucide-react';

type Sensor = { id: string; parent: string; hardware: string; name: string; kind: string; value: number };
type Snapshot = {
  sensors: Sensor[];
  battery: { percent: number | null; charging: boolean | null; on_ac: boolean | null; present: boolean | null };
  sources: string[];
  thermal_throttling: boolean | null;
  notices: string[];
};
const units: Record<string, string> = { Temperature: '°C', Clock: 'MHz', Fan: 'RPM', Power: 'W', Load: '%', Data: 'GB', SmallData: 'MB', Voltage: 'V', Level: '%', Factor: '' };

export function HardwareSensors() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await invoke<Snapshot>('get_hardware_sensors');
        if (active) { setSnapshot(next); setError(''); }
      } catch (e) { if (active) { setError(String(e)); setSnapshot(null); } }
      finally { if (active) timer = setTimeout(poll, 10000); }
    }
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, []);
  const sensors = (snapshot?.sensors ?? []).filter(s => ['Temperature', 'Clock', 'Fan', 'Power'].includes(s.kind) || /vram|memory used|memory free/i.test(s.name));
  const hardware = [...new Set(sensors.map(s => s.hardware || s.parent))];
  const battery = snapshot?.battery;
  return <section className="gcc-card space-y-4 p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-bold"><Thermometer size={17}/> Hardware sensors</h3>
      <span className="gcc-pill">{snapshot?.sources.join(' · ') || 'Provider unavailable'}</span>
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="gcc-card-subtle">
        <p className="text-sm text-neutral-400"><BatteryCharging size={14} className="inline"/> Battery</p>
        <strong>{battery?.present === false ? 'No battery detected' : battery?.percent != null ? battery.percent + '%' : 'Unavailable'}</strong>
        <p className="text-xs text-neutral-400">{battery?.charging ? 'Charging' : battery?.on_ac === true ? 'AC power' : battery?.on_ac === false ? 'Battery power' : 'Power source unknown'}</p>
      </div>
      <div className="gcc-card-subtle">
        <p className="text-sm text-neutral-400">Thermal throttling</p>
        <strong>{snapshot?.thermal_throttling == null ? 'Unknown' : snapshot.thermal_throttling ? 'Reported active' : 'Not reported active'}</strong>
        <p className="text-xs text-neutral-400">Requires an explicit throttling sensor.</p>
      </div>
    </div>
    {hardware.map(name => <details key={name} className="gcc-card-subtle">
      <summary className="cursor-pointer font-semibold">{name} · {sensors.filter(s => (s.hardware || s.parent) === name).length} readings</summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {sensors.filter(s => (s.hardware || s.parent) === name).map(s => <div key={s.id} className="flex justify-between gap-2 text-sm">
          <span className="text-neutral-400">{s.name}</span><strong>{s.value.toFixed(1)} {units[s.kind] ?? ''}</strong>
        </div>)}
      </div>
    </details>)}
    {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    {snapshot?.notices.map(n => <p key={n} className="text-xs text-neutral-400">{n}</p>)}
    {!sensors.length && <p className="text-xs text-neutral-400">Detailed CPU and AMD/Intel readings depend on a supported sensor provider. LibreHardwareMonitor must expose its local WMI sensors for this source.</p>}
  </section>;
}
