import { useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { Lightbulb, Palette, RefreshCw } from 'lucide-react';

type LightDevice = { id: string; name: string; vendor: string; leds: number; color: [number, number, number] | null };
const presets = ['#ff334d', '#ff923d', '#ffd568', '#36d9ba', '#448bff', '#aa61ff', '#ffffff', '#000000'];
function hex(color: [number, number, number] | null) {
  return color ? '#' + color.map(c => c.toString(16).padStart(2, '0')).join('') : '#ff334d';
}
function rgb(value: string): [number, number, number] {
  return [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)) as [number, number, number];
}
export function LightingPage({ embedded = false }: { embedded?: boolean }) {
  const [devices, setDevices] = useState<LightDevice[]>([]);
  const [colors, setColors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState(false);
  const [message, setMessage] = useState('');
  async function refresh() {
    if (!isTauri()) { setMessage('Lighting requires the desktop app.'); return; }
    setBusy(true); setMessage('');
    try {
      const list = await invoke<LightDevice[]>('lighting_list');
      setDevices(list); setConnected(true);
      setColors(Object.fromEntries(list.map(d => [d.id, hex(d.color)])));
    } catch (error) { setConnected(false); setDevices([]); setMessage(String(error)); }
    finally { setBusy(false); }
  }
  async function apply(device: LightDevice) {
    setBusy(true); setMessage('');
    try {
      await invoke('lighting_set', { id: device.id, color: rgb(colors[device.id] ?? hex(device.color)) });
      setMessage('Color sent to ' + device.name + '. Device support depends on its OpenRGB mode.');
    } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  }
  return <div className="gcc-content-page space-y-5">
    {!embedded && <header><p className="text-xs uppercase tracking-widest opacity-70">Hardware</p>
      <h1 className="mt-1 text-3xl font-bold">ONYX Lighting</h1>
      <p className="mt-2 text-sm opacity-75">Set colors on devices exposed by your local OpenRGB SDK server.</p></header>}
    <section className="gcc-card space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Lightbulb size={19} /> OpenRGB connection</h2>
        <button className="gcc-btn" disabled={busy} onClick={() => void refresh()}><RefreshCw size={15} /> {connected ? 'Refresh devices' : 'Connect locally'}</button>
      </div>
      <p className="text-sm opacity-75">Start the OpenRGB SDK server on this computer. ONYX connects only to 127.0.0.1:6742. No lighting changes occur until you apply a color.</p>
      {message && <p role="status" className="text-sm">{message}</p>}
      {connected && !devices.length && <p className="text-sm opacity-75">OpenRGB is connected but reports no devices.</p>}
    </section>
    <div className="grid gap-4 lg:grid-cols-2">{devices.map(d => <section key={d.id} className="gcc-card space-y-4 p-5">
      <div className="flex items-center gap-3"><span className="rounded-xl bg-white/10 p-3"><Palette size={20} /></span>
        <div><h2 className="font-semibold">{d.name}</h2><p className="text-xs opacity-70">{d.vendor || 'OpenRGB'} · {d.leds} LEDs</p></div></div>
      {d.leds > 0 ? <>
        <label className="flex items-center gap-3 text-sm">Color
          <input type="color" aria-label={d.name + ' color'} value={colors[d.id] ?? hex(d.color)}
            onChange={e => setColors({ ...colors, [d.id]: e.target.value })} />
          <span className="font-mono">{colors[d.id] ?? hex(d.color)}</span>
        </label>
        <div className="flex flex-wrap gap-2">{presets.map(c => <button key={c} aria-label={'Select ' + c}
          aria-pressed={colors[d.id] === c} className="h-7 w-7 rounded-full border-2 border-white/30 focus-visible:outline" style={{ backgroundColor: c }}
          onClick={() => setColors({ ...colors, [d.id]: c })} />)}</div>
        <button className="gcc-btn" disabled={busy} onClick={() => void apply(d)}>Apply color</button>
      </> : <p className="text-sm opacity-70">No controllable LED colors reported.</p>}
    </section>)}</div>
  </div>;
}
