import React, { useEffect, useState } from 'react';
import { Activity, Cpu, MemoryStick, Zap } from 'lucide-react';
import { mediaService, MemReductStatus, Metrics, PowerProfiles } from '../../services/mediaService';

export const LivePerformance: React.FC = () => {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [profiles, setProfiles] = useState<PowerProfiles | null>(null);
  const [metricError, setMetricError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [changing, setChanging] = useState(false);
  const [memoryNotice, setMemoryNotice] = useState('');
  const [trimming, setTrimming] = useState(false);
  const [memReduct, setMemReduct] = useState<MemReductStatus | null>(null);
  const [memReductBusy, setMemReductBusy] = useState(false);
  const [memReductNotice, setMemReductNotice] = useState('');

  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const next = await mediaService.metrics();
        if (mounted) { setMetrics(next); setMetricError(''); }
      } catch (error) {
        if (mounted) setMetricError(String(error));
      } finally {
        if (mounted) timer = setTimeout(poll, 1500);
      }
    }
    void poll();
    mediaService.powerProfiles().then(next => { if (mounted) setProfiles(next); })
      .catch(error => { if (mounted) setProfileError(String(error)); });
    mediaService.memReductStatus().then(next => { if (mounted) setMemReduct(next); })
      .catch(() => {});
    return () => { mounted = false; clearTimeout(timer); };
  }, []);

  async function changeProfile(id: string) {
    setChanging(true);
    setProfileError('');
    try {
      await mediaService.setPowerProfile(id);
      setProfiles(await mediaService.powerProfiles());
    } catch (error) {
      setProfileError(String(error));
    } finally { setChanging(false); }
  }

  const ramPercent = metrics && metrics.ram_total_mb > 0 ? 100 * metrics.ram_used_mb / metrics.ram_total_mb : 0;
  return (
    <section className="space-y-4">
      <h3 className="flex items-center gap-2 font-bold text-white"><Activity className="h-5 w-5 text-cyan-400" /> Live system metrics</h3>
      {metricError && <p role="alert" className="text-sm text-rose-300">{metricError}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {[
          { label: 'CPU', icon: Cpu, value: metrics?.cpu_percent ?? null, detail: metrics?.cpu_percent != null ? `${metrics.cpu_percent.toFixed(1)}%` : 'Sampling…' },
          { label: 'Memory', icon: MemoryStick, value: metrics ? ramPercent : null, detail: metrics ? `${(metrics.ram_used_mb / 1024).toFixed(1)} / ${(metrics.ram_total_mb / 1024).toFixed(1)} GiB` : 'Waiting…' },
        ].map(({ label, icon: Icon, value, detail }) => (
          <div key={label} className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-5">
            <div className="flex items-center gap-2 text-sm text-neutral-400"><Icon className="h-4 w-4 text-cyan-400" />{label}</div>
            <div className="my-3 text-2xl font-bold text-white">{detail}</div>
            <div className="h-2 overflow-hidden rounded-full bg-neutral-800"><div className="h-full rounded-full bg-cyan-400 transition-all" style={{ width: `${value ?? 0}%` }} /></div>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-5">
        <h3 className="font-bold text-white">Mem Reduct</h3>
        <p className="my-2 text-sm text-neutral-400">Run the installed Windows utility's default system-memory cleanup. Cleanup can cause temporary paging and does not guarantee higher FPS.</p>
        <p className="mb-3 break-all text-xs text-neutral-400">{memReduct?.available ? `Detected · ${memReduct.installation}` : 'Mem Reduct was not detected. Install it on Windows or add its folder to PATH, then reopen this page.'}</p>
        <button disabled={!memReduct?.available || memReductBusy} onClick={async () => {
          setMemReductBusy(true);
          setMemReductNotice('');
          try {
            await mediaService.runMemReduct();
            setMemReductNotice('Mem Reduct finished. Check its results for the amount cleaned.');
          } catch (error) { setMemReductNotice(String(error)); }
          finally { setMemReductBusy(false); }
        }} className="rounded-lg border border-cyan-700 px-4 py-2 text-sm font-semibold text-cyan-300 disabled:opacity-40">
          {memReductBusy ? 'Cleaning…' : 'Run Mem Reduct'}
        </button>
        {memReductNotice && <p role="status" className="mt-2 text-sm text-neutral-300">{memReductNotice}</p>}
      </div>
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-5">
        <h3 className="font-bold text-white">Memory cleanup</h3>
        <p className="my-2 text-sm text-neutral-400">Release reclaimable memory from the GAMING-OCD native process. This does not clear other games or system caches.</p>
        <button disabled={trimming} onClick={async () => {
          setTrimming(true);
          try {
            await mediaService.reduceMemory();
            setMemoryNotice('Application memory cleanup requested.');
          } catch (error) { setMemoryNotice(String(error)); }
          finally { setTrimming(false); }
        }} className="rounded-lg border border-cyan-700 px-4 py-2 text-sm font-semibold text-cyan-300">Clean app memory</button>
        {memoryNotice && <p role="status" className="mt-2 text-sm text-neutral-300">{memoryNotice}</p>}
      </div>
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/50 p-5">
        <h3 className="mb-3 flex items-center gap-2 font-bold text-white"><Zap className="h-4 w-4 text-cyan-400" /> System power profile</h3>
        {profileError && <p role="alert" className="mb-3 text-sm text-rose-300">{profileError}</p>}
        <div className="flex flex-wrap gap-2">
          {profiles?.available.map(profile => (
            <button key={profile.id} disabled={changing || profile.id === profiles.active} onClick={() => void changeProfile(profile.id)}
              className={`rounded-lg border px-4 py-2 text-sm font-semibold disabled:cursor-default ${profile.id === profiles.active ? 'border-cyan-500 bg-cyan-500/15 text-cyan-300' : 'border-neutral-700 bg-neutral-900 text-neutral-300 hover:border-cyan-600'}`}>
              {profile.name}{profile.id === profiles.active ? ' · Active' : ''}
            </button>
          ))}
        </div>
        {profiles?.available.length === 0 && <p className="text-sm text-neutral-400">No power profiles were reported by the OS.</p>}
        <p className="mt-3 text-xs text-neutral-500">Changing a profile updates the operating system power setting.</p>
      </div>
    </section>
  );
};
