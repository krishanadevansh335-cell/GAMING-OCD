import { useDialogs } from '../../components/dialogs/DialogProvider';
import React, { useEffect, useState } from 'react';
import { Activity, Cpu, Gauge, MemoryStick, Thermometer } from 'lucide-react';
import { mediaService, Metrics, GpuSample } from '../../services/mediaService';
import { TelemetryChart } from './TelemetryChart';
import { ActivityBadge, AnimatedNumber } from '../../components/motion/GccMotion';
import { Card, CardContent, CardHeader } from '../../components/ui/card';
import { SpotlightCard, BlurFade } from '../../components/motion';

export const LivePerformance: React.FC = () => {
  const dialogs = useDialogs();
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [gpus, setGpus] = useState<GpuSample[]>([]);
  const [gpuError, setGpuError] = useState('');
  const [metricError, setMetricError] = useState('');
  const [memoryNotice, setMemoryNotice] = useState('');
  const [trimming, setTrimming] = useState(false);
  const [samples, setSamples] = useState<{ cpu: number; ram: number }[]>([]);
  const [gpuSamples, setGpuSamples] = useState<number[]>([]);

  useEffect(() => {
    let mounted = true;
    let timer: ReturnType<typeof setTimeout>;
    async function pollGpu() {
      try {
        const samples = await mediaService.gpuMetrics();
        if (mounted) {
          setGpus(samples); setGpuError('');
          const load = samples[0]?.utilization_percent;
          if (load != null) setGpuSamples(previous => [...previous.slice(-59), load]);
        }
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
        if (mounted) {
          setMetrics(next); setMetricError('');
          const cpu = next.cpu_percent;
          if (cpu != null && next.ram_total_mb > 0) {
            setSamples(previous => [...previous.slice(-59), { cpu, ram: 100 * next.ram_used_mb / next.ram_total_mb }]);
          }
        }
      } catch (error) {
        if (mounted) setMetricError(String(error));
      } finally {
        if (mounted) timer = setTimeout(poll, 1500);
      }
    }
    void poll();
    return () => { mounted = false; clearTimeout(timer); };
  }, []);

  const ramPercent = metrics && metrics.ram_total_mb > 0 ? 100 * metrics.ram_used_mb / metrics.ram_total_mb : 0;

  return (
    <div className="gcc-live-bento">
      <div className="gcc-performance-heading">
        <h3><Activity size={17} /> System usage</h3>
        <ActivityBadge active={Boolean(metrics && !metricError)}>{metricError ? 'Sampling unavailable' : metrics ? 'Live sampling' : 'Waiting for samples'}</ActivityBadge>
      </div>
      {metricError && <p role="alert" className="gcc-alert gcc-alert-err">{metricError}</p>}
      <div className="gcc-system-charts">
        {[
          { label: 'CPU usage', icon: Cpu, value: metrics?.cpu_percent ?? null, values: samples.map(s => s.cpu), detail: metrics?.cpu_percent != null ? metrics.cpu_percent.toFixed(1) + '%' : '—' },
          { label: 'System memory', icon: MemoryStick, value: metrics ? ramPercent : null, values: samples.map(s => s.ram), detail: metrics ? (metrics.ram_used_mb / 1024).toFixed(1) + ' GiB' : '—' },
        ].map(({ label, icon: Icon, value, values, detail }) => (
          <SpotlightCard key={label} className="gcc-telemetry-spotlight" spotColor="rgba(255, 210, 206, 0.14)" spotSize={300}>
            <Card className="gcc-telemetry-panel">
              <CardHeader className="gcc-telemetry-label"><span className="gcc-metric-icon"><Icon size={18} /></span><span>{label}</span></CardHeader>
              <CardContent className="p-0">
                <strong className="gcc-telemetry-value">{value == null ? detail : label === 'CPU usage' ? <AnimatedNumber value={value} suffix="%" /> : <AnimatedNumber value={value / 1024 * (metrics?.ram_total_mb ?? 0) / 100} suffix=" GiB" />}</strong>
                <TelemetryChart values={values} label={label + ' recent samples'} />
                <div className="gcc-chart-footer"><span>{value == null ? 'Waiting for samples' : 'Current utilization'}</span><span>{values.length ? `Peak ${Math.max(...values).toFixed(1)}%` : '—'}</span></div>
              </CardContent>
            </Card>
          </SpotlightCard>
        ))}
        <SpotlightCard className="gcc-telemetry-spotlight" spotColor="rgba(196, 178, 255, 0.14)" spotSize={300}>
          <Card className="gcc-telemetry-panel">
            <CardHeader className="gcc-telemetry-label"><span className="gcc-metric-icon"><Gauge size={18} /></span><span>GPU usage</span></CardHeader>
            <CardContent className="p-0">
              <strong className="gcc-telemetry-value">{gpus[0]?.utilization_percent != null ? <AnimatedNumber value={gpus[0].utilization_percent} suffix="%" /> : '—'}</strong>
              <TelemetryChart values={gpuSamples} label="GPU usage recent samples" />
              <div className="gcc-chart-footer"><span>{gpus[0]?.name ?? (gpuError || 'No GPU telemetry reported')}</span><span>{gpuSamples.length ? `Peak ${Math.max(...gpuSamples).toFixed(1)}%` : '—'}</span></div>
            </CardContent>
          </Card>
        </SpotlightCard>
      </div>
      {gpus.length > 0 && <div className="gcc-gpu-details">
        {gpus.map((gpu, index) => <div key={gpu.name + index} className="gcc-utility-detail">
          <span className="gcc-telemetry-label"><Thermometer size={15} /> {gpu.name}</span>
          <span>{gpu.temperature_celsius ?? '—'} °C</span>
          <span>VRAM {gpu.memory_used_mib ?? '—'} / {gpu.memory_total_mib ?? '—'} MiB</span>
        </div>)}
      </div>}
      <BlurFade delayMs={50} className="min-w-0">
      <div className="gcc-bento-utilities">
        <div className="gcc-bento-utility">
          <div className="space-y-2">
            <h3 className="flex items-center gap-2 text-base font-bold text-white"><MemoryStick size={16} className="text-emerald-400" /> Clean ONYX memory</h3>
            <p className="text-xs leading-relaxed text-neutral-400">
              Releases unused memory held by ONYX. This does not clean other apps or guarantee higher FPS.
            </p>
          </div>
          <div className="space-y-2">
            <button disabled={trimming} onClick={async () => {
              if (!await dialogs.confirm('Clean Onyx memory? This releases reclaimable memory from Onyx only.')) return;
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
      </BlurFade>
    </div>
  );
};
