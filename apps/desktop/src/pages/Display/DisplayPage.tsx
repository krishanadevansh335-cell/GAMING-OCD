import { useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { Monitor, RefreshCw } from 'lucide-react';

type Display = { id: string; name: string; primary: boolean; width: number; height: number; hz: number; rates: number[] };
export function DisplayPage({ embedded = false }: { embedded?: boolean }) {
  const [displays, setDisplays] = useState<Display[]>([]);
  const [rates, setRates] = useState<Record<string, number>>({});
  const [pending, setPending] = useState<string | null>(null);
  const token = useRef<string | null>(null);
  const [remaining, setRemaining] = useState(15);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function refresh() {
    if (!isTauri()) { setMessage('Display controls require the desktop app.'); return; }
    try { setDisplays(await invoke<Display[]>('display_list')); }
    catch (error) { setMessage(String(error)); }
  }
  useEffect(() => {
    void refresh();
    return () => { if (token.current) { void invoke('display_revert', { id: token.current }).catch(() => {}); token.current = null; } };
  }, []);
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => setRemaining(s => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [pending]);
  useEffect(() => {
    if (pending && remaining === 0) {
      token.current = null; setPending(null); setMessage('Display change timed out and was reverted.');
      const timer = window.setTimeout(() => void refresh(), 500);
      return () => window.clearTimeout(timer);
    }
  }, [pending, remaining]);
  async function apply(display: Display) {
    setBusy(true);
    try {
      const id = await invoke<string>('display_apply', { id: display.id, hz: rates[display.id] ?? display.hz });
      token.current = id; setRemaining(15); setPending(id); setMessage('Keep the new refresh rate if the screen looks correct.');
    } catch (error) { setMessage(String(error)); }
    finally { setBusy(false); }
  }
  async function finish(keep: boolean) {
    if (!token.current) return;
    setBusy(true);
    try {
      await invoke(keep ? 'display_confirm' : 'display_revert', { id: token.current });
      setMessage(keep ? 'Refresh rate confirmed.' : 'Previous refresh rate restored.');
    } catch (error) { setMessage(String(error)); }
    finally { token.current = null; setPending(null); setBusy(false); await refresh(); }
  }
  return <div className={embedded ? "space-y-5" : "space-y-5 p-4 md:p-6"}>
    {!embedded && <header><p className="text-xs uppercase tracking-widest opacity-65">Hardware</p><h1 className="mt-1 text-3xl font-bold">ONYX Display</h1>
      <p className="mt-2 text-sm opacity-75">Inspect connected displays and select a supported refresh rate.</p></header>}
    <button className="gcc-btn" disabled={!!pending || busy} onClick={() => void refresh()}><RefreshCw size={16} /> Refresh displays</button>
    {pending && <section className="gcc-card space-y-3 border border-amber-400/50 p-4" role="alert">
      <h2 className="font-semibold">Keep this display setting?</h2><p className="text-sm">Reverting automatically in {remaining} seconds.</p>
      <div className="flex gap-2"><button className="gcc-btn" disabled={busy} onClick={() => void finish(true)}>Keep</button>
        <button className="gcc-btn" disabled={busy} onClick={() => void finish(false)}>Revert</button></div>
    </section>}
    <div className="grid gap-4 xl:grid-cols-2">{displays.map(d => <section key={d.id} className="gcc-card space-y-4 p-5">
      <div className="flex items-center gap-3"><span className="rounded-xl bg-white/10 p-3"><Monitor size={23} /></span>
        <div><h2 className="font-semibold">{d.name || d.id}</h2><p className="text-xs opacity-70">{d.primary ? 'Primary · ' : ''}{d.id}</p></div></div>
      <p className="text-sm">{d.width} × {d.height} · {d.hz} Hz current</p>
      <div className="flex flex-wrap items-center gap-3"><label className="text-sm">Refresh rate
        <select className="gcc-control ml-2" value={rates[d.id] ?? d.hz} onChange={e => setRates({ ...rates, [d.id]: Number(e.target.value) })}>
          {[...new Set([d.hz, ...d.rates])].sort((a,b) => a-b).map(hz => <option key={hz} value={hz}>{hz} Hz</option>)}
        </select></label>
        <button className="gcc-btn" disabled={!!pending || busy || (rates[d.id] ?? d.hz) === d.hz} onClick={() => void apply(d)}>Apply</button></div>
    </section>)}</div>
    {!displays.length && <p className="text-sm opacity-75">No connected displays found.</p>}
    <p className="text-sm opacity-80" role="status">{message}</p>
  </div>;
}
