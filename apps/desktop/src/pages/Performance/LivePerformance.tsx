import React, { useEffect, useState } from 'react';
import { Activity, Cpu, Gauge, MemoryStick, Sparkles, Thermometer, Zap } from 'lucide-react';
import { mediaService, MemReductStatus, Metrics, PowerProfiles, GpuSample } from '../../services/mediaService';

export const LivePerformance: React.FC = () => {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [gpus, setGpus] = useState<GpuSample[]>([]);
  const [gpuError, setGpuError] = useState('');
  const [profiles, setProfiles] = useState<PowerProfiles | null>(null);
  const [metricError, setMetricError] = useState('');
  const [profileError, setProfileError] = useState('');
  const [changing, setChanging] = useState(false);
  const [memoryNotice, setMemoryNotice] = useState('');
  const [trimming, setTrimming] = useState(false);
  const [memReduct, setMemReduct] = useState<MemReductStatus | null>(null);
  const [memReductBusy, setMemReductBusy] = useState(false);
  const [memReductNotice, setMemReductNotice] = useState('');
  const [confirmCleanup, setConfirmCleanup] = useState(false);

  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setTimeout>;
    async function pollGpu() {
      try {
        const samples = await mediaService.gpuMetrics();
        if (mounted) { setGpus(samples); setGpuError(''); }
      } catch (error) {
        if (mounted) { setGpus([]); setGpuError(String(error)); }
      } finally {
        if (mounted) timer = setTimeout(pollGpu, 5000);
      }
    }
    void pollGpu();
    return () => { mounted = false; clearTimeout(timer); };
  }, []);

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
      <h3 className="flex items-center gap-2 text-base font-bold text-white">
        <Activity className="h-5 w-5 text-emerald-400" /> Live system metrics
      </h3>
      {metricError && <p role="alert" className="gcc-alert gcc-alert-err">{metricError}</p>}

      <div className="grid gap-4 md:grid-cols-2">
        {[
          { label: 'CPU Utilization', icon: Cpu, value: metrics?.cpu_percent ?? null, detail: metrics?.cpu_percent != null ? `${metrics.cpu_percent.toFixed(1)}%` : 'Sampling…' },
          { label: 'System Memory', icon: MemoryStick, value: metrics ? ramPercent : null, detail: metrics ? `${(metrics.ram_used_mb / 1024).toFixed(1)} / ${(metrics.ram_total_mb / 1024).toFixed(1)} GiB` : 'Waiting…' },
        ].map(({ label, icon: Icon, value, detail }) => (
          <div key={label} className="gcc-card space-y-3">
            <div className="flex items-center justify-between text-xs font-semibold text-neutral-400">
              <span className="flex items-center gap-2"><Icon className="h-4 w-4 text-emerald-400" />{label}</span>
              <span className="font-mono text-[11px]">{value != null ? `${value.toFixed(0)}%` : '—'}</span>
            </div>
            <div className="font-bold text-white" style={{ fontSize: 26, fontVariantNumeric: 'tabular-nums' }}>{detail}</div>
            <div className="h-2 overflow-hidden rounded-full bg-neutral-800/90">
              <div className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-400 transition-all duration-300" style={{ width: `${Math.min(100, Math.max(0, value ?? 0))}%` }} />
            </div>
          </div>
        ))}
      </div>

      <div className="gcc-card space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-base font-bold text-white"><Gauge size={17} className="text-emerald-400" /> GPU telemetry</h3>
          <span className="gcc-pill">{gpus.length ? `${gpus.length} detected` : 'Read-only'}</span>
        </div>
        {gpus.length > 0 ? (
          <div className="grid gap-3 md:grid-cols-2">
            {gpus.map((gpu, index) => {
              const vramPct = gpu.memory_used_mib != null && gpu.memory_total_mib ? (100 * gpu.memory_used_mib) / gpu.memory_total_mib : 0;
              return (
                <div key={`${gpu.name}-${index}`} className="gcc-card-subtle space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-bold text-white">{gpu.name}</p>
                    <span className="gcc-pill">
                      <Thermometer size={12} className="text-amber-300" /> {gpu.temperature_celsius ?? '—'} °C
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-neutral-400">
                      <span>Core load</span><span className="font-mono text-neutral-200">{gpu.utilization_percent ?? '—'}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-neutral-800">
                      <div className="h-full rounded-full bg-emerald-400 transition-all" style={{ width: `${Math.min(100, Math.max(0, gpu.utilization_percent ?? 0))}%` }} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs text-neutral-400">
                      <span>VRAM</span><span className="font-mono text-neutral-200">{gpu.memory_used_mib ?? '—'} / {gpu.memory_total_mib ?? '—'} MiB</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-neutral-800">
                      <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${Math.min(100, Math.max(0, vramPct))}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-neutral-400">{gpuError || 'No NVIDIA telemetry reported on this device.'}</p>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="gcc-card flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-base font-bold text-white"><Sparkles size={16} className="text-emerald-400" /> Mem Reduct</h3>
              <span className={`gcc-pill ${memReduct?.available ? 'gcc-pill-emerald' : 'gcc-pill-slate'}`}>
                {memReduct?.available ? 'Detected' : 'Not installed'}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-neutral-400">
              Runs the installed Windows utility’s default system-memory cleanup. May cause temporary paging and does not guarantee higher FPS.
            </p>
            {memReduct?.installation && <p className="break-all font-mono text-[11px] text-neutral-500">{memReduct.installation}</p>}
          </div>
          <div className="space-y-2">
            <button disabled={!memReduct?.available || memReductBusy} onClick={() => setConfirmCleanup(true)} className="gcc-btn">
              {memReductBusy ? 'Cleaning…' : 'Run Mem Reduct'}
            </button>
            {memReductNotice && <p role="status" className="text-xs text-neutral-300">{memReductNotice}</p>}
          </div>
        </div>

        <div className="gcc-card flex flex-col justify-between gap-3">
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-base font-bold text-white"><MemoryStick size={16} className="text-emerald-400" /> App memory cleanup</h3>
            <p className="text-xs leading-relaxed text-neutral-400">
              Releases reclaimable pages from the GAMING-OCD native process only. Does not affect running games or OS file caches.
            </p>
          </div>
          <div className="space-y-2">
            <button disabled={trimming} onClick={async () => {
              setTrimming(true);
              try {
                await mediaService.reduceMemory();
                setMemoryNotice('Application memory cleanup requested.');
              } catch (error) { setMemoryNotice(String(error)); }
              finally { setTrimming(false); }
            }} className="gcc-btn">Clean app memory</button>
            {memoryNotice && <p role="status" className="text-xs text-neutral-300">{memoryNotice}</p>}
          </div>
        </div>
      </div>

      {confirmCleanup && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/65 p-4 backdrop-blur-sm" role="presentation">
          <div role="dialog" aria-modal="true" aria-labelledby="cleanup-title" className="gcc-card max-w-md space-y-4">
            <h3 id="cleanup-title" className="text-lg font-bold text-white">Clean system memory?</h3>
            <p className="text-sm text-neutral-300">Mem Reduct will run its default cleanup. This may temporarily increase disk activity and Windows may request approval separately.</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setConfirmCleanup(false)} className="gcc-btn">Cancel</button>
              <button onClick={async () => {
                setConfirmCleanup(false);
                setMemReductBusy(true);
                setMemReductNotice('');
                try {
                  await mediaService.runMemReduct();
                  setMemReductNotice('Mem Reduct finished. Check its window for the amount cleaned.');
                } catch (error) { setMemReductNotice(String(error)); }
                finally { setMemReductBusy(false); }
              }} className="gcc-btn gcc-btn-primary">Yes, clean</button>
            </div>
          </div>
        </div>
      )}

      <div className="gcc-card space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-bold text-white"><Zap className="h-4 w-4 text-emerald-400" /> System power plans</h3>
          {profiles?.active && (
            <span className="gcc-pill gcc-pill-emerald">
              Active · {profiles.available.find(plan => plan.id.toLowerCase() === profiles.active?.toLowerCase())?.name ?? profiles.active}
            </span>
          )}
        </div>
        {profileError && <p role="alert" className="gcc-alert gcc-alert-err">{profileError}</p>}
        <div className="flex flex-wrap gap-2">
          {profiles?.available.map(profile => {
            const active = profile.id === profiles.active;
            return (
              <button
                key={profile.id}
                disabled={changing || active}
                onClick={() => void changeProfile(profile.id)}
                className={`gcc-btn ${active ? 'gcc-btn-primary opacity-100' : ''}`}
              >
                {profile.name}{active ? ' · Active' : ''}
              </button>
            );
          })}
        </div>
        {profiles?.available.length === 0 && <p className="text-sm text-neutral-400">No power profiles were reported by the OS.</p>}
        <p className="text-xs text-neutral-500">
          Vendor plans such as Acer are provided by your OEM. Selecting a plan updates Windows power settings immediately.
        </p>
        {profiles && !profiles.available.some(plan => ['8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c', 'e9a42b02-d5df-448d-aa00-03f14749eb61'].includes(plan.id.toLowerCase())) && (
          <p className="text-xs text-amber-300/80">
            No High Performance or Ultimate Performance plan is listed. Check Windows Settings → System → Power &amp; battery for power modes.
          </p>
        )}
      </div>
    </section>
  );
};
