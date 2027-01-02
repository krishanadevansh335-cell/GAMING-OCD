import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { Gamepad2, Keyboard, Mouse, RefreshCw, Usb } from 'lucide-react';
import { readDevicePreferences, saveDevicePreferences } from '../../services/devicePreferences';

type Peripheral = { name: string; class: string; status: string };
type Pad = { index: number; id: string; mapping: string; axes: number[]; buttons: boolean[] };
function readPads(): Pad[] {
  if (!navigator.getGamepads) return [];
  return Array.from(navigator.getGamepads()).filter((p): p is Gamepad => !!p && p.connected)
    .map(p => ({ index: p.index, id: p.id, mapping: p.mapping, axes: Array.from(p.axes), buttons: p.buttons.map(b => b.pressed) }));
}
export function DevicesPage({ embedded = false }: { embedded?: boolean }) {
  const [devices, setDevices] = useState<Peripheral[]>([]);
  const [pads, setPads] = useState<Pad[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [preferences, setPreferences] = useState(readDevicePreferences);
  function updatePreferences(next: typeof preferences) {
    setPreferences(next); saveDevicePreferences(next);
  }
  async function refresh() {
    if (!isTauri()) { setMessage('Device discovery requires the desktop app.'); return; }
    setBusy(true); setMessage('');
    try { setDevices(await invoke<Peripheral[]>('devices_list')); }
    catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  }
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      try { setPads(readPads()); } catch { setMessage('Controller access is unavailable in this runtime.'); }
    }, 150);
    return () => window.clearInterval(timer);
  }, []);
  const pad = pads.find(p => p.index === selected) ?? pads[0];
  return <div className={embedded ? "space-y-5" : "space-y-5 p-4 md:p-6"}>
    {!embedded && <header><p className="text-xs uppercase tracking-widest opacity-65">Hardware</p><h1 className="mt-1 text-3xl font-bold">ONYX Devices</h1>
      <p className="mt-2 text-sm opacity-75">Inspect input devices and test controller inputs.</p></header>}
    <section className="gcc-card space-y-4 p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Gamepad2 size={20} /> Controller tester</h2>
      {!pad && <p className="text-sm opacity-75">Connect a controller and press a button to make it visible.</p>}
      {pad && <>
        <select className="gcc-control max-w-full" aria-label="Controller to test" value={pad.index} onChange={e => setSelected(Number(e.target.value))}>
          {pads.map(p => <option key={p.index} value={p.index}>{p.id}</option>)}
        </select>
        <p className="text-xs opacity-70">Mapping · {pad.mapping || 'Device specific'}</p>
        <button className="gcc-btn" disabled={preferences.preferredPad === pad.id}
          onClick={() => updatePreferences({ ...preferences, preferredPad: pad.id })}>
          {preferences.preferredPad === pad.id ? 'Preferred for Console Mode' : 'Use for Console Mode'}
        </button>
        <div className="flex flex-wrap gap-2">{pad.buttons.map((pressed, i) =>
          <span key={i} className={'rounded-lg border px-3 py-2 text-xs ' + (pressed ? 'border-red-400 bg-red-500/30' : 'border-white/15 bg-white/5')}>B{i}</span>)}</div>
        <div className="grid gap-3 sm:grid-cols-2">{pad.axes.map((axis, i) => <div key={i}>
          <div className="flex justify-between text-xs"><span>Axis {i}</span><span>{axis.toFixed(2)}</span></div>
          <div className="relative mt-1 h-2 rounded bg-white/10"><span className="absolute top-0 h-2 w-2 rounded-full bg-red-400" style={{ left: 'calc(' + ((axis + 1) * 50) + '% - 4px)' }} /></div>
        </div>)}</div>
      </>}
      <label className="block text-sm">Console stick threshold · {Math.round(preferences.deadzone * 100)}%
        <input className="mt-2 block w-full accent-red-400" type="range" min="0.2" max="0.9" step="0.05"
          value={preferences.deadzone} onChange={e => updatePreferences({ ...preferences, deadzone: Number(e.target.value) })} />
      </label>
      <p className="text-xs opacity-65">Higher thresholds reduce accidental navigation from stick drift. ONYX uses the first connected controller if the preferred one is absent.</p>
      <p className="text-xs opacity-65">Controller input is read through the browser Gamepad API. Availability depends on the controller and runtime.</p>
    </section>
    <section className="gcc-card space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 text-lg font-semibold"><Usb size={20} /> Windows input devices</h2>
        <button className="gcc-btn" disabled={busy} onClick={() => void refresh()}><RefreshCw size={15} /> {busy ? 'Scanning…' : 'Refresh'}</button></div>
      <div className="grid gap-2 md:grid-cols-2">{devices.map((d, i) => <div key={d.class + d.name + i} className="flex items-center gap-3 rounded-xl border border-white/10 bg-black/10 p-3">
        {d.class === 'Keyboard' ? <Keyboard size={19} /> : d.class === 'Mouse' ? <Mouse size={19} /> : <Usb size={19} />}
        <div className="min-w-0"><p className="break-words text-sm font-medium">{d.name}</p><p className="text-xs opacity-65">{d.class} · {d.status}</p></div>
      </div>)}</div>
      {!busy && !devices.length && <p className="text-sm opacity-75">No input devices listed.</p>}
      <p className="text-xs opacity-65">Device settings such as DPI, RGB and firmware remain in the manufacturer’s software.</p>
      <p role="status" className="text-sm">{message}</p>
    </section>
  </div>;
}
