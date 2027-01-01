import { useEffect, useRef, useState } from 'react';
import { createProcessingGraph, processingPresets, readProcessing, saveProcessing, type AudioProcessing } from '../../services/audioProcessing';
import { readAudioPreferences } from '../../services/audioPreferences';

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

export function AudioProcessingPanel() {
  const [settings, setSettings] = useState(readProcessing);
  const [monitoring, setMonitoring] = useState<'monitor' | 'route' | null>(null);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [routeOutput, setRouteOutput] = useState('');
  const [starting, setStarting] = useState(false);
  const [notice, setNotice] = useState('');
  const stop = useRef<() => void>(() => {});
  const monitorGraph = useRef<Awaited<ReturnType<typeof createProcessingGraph>> | undefined>(undefined);
  const generation = useRef(0);
  useEffect(() => () => { generation.current++; stop.current(); }, []);
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    const refresh = () => void media.enumerateDevices().then(devices =>
      setOutputs(devices.filter(d => d.kind === 'audiooutput' && d.deviceId !== 'default'))
    ).catch(() => {});
    refresh();
    media.addEventListener('devicechange', refresh);
    return () => media.removeEventListener('devicechange', refresh);
  }, []);
  function change(next: AudioProcessing) {
    try { saveProcessing(next); monitorGraph.current?.update(next); setSettings(next); setNotice(''); }
    catch { setNotice('Could not save audio settings on this device.'); }
  }
  async function monitor(mode: 'monitor' | 'route') {
    if (monitoring) { generation.current++; stop.current(); stop.current = () => {}; setMonitoring(null); return; }
    if (starting) return;
    if (mode === 'route' && !routeOutput) { setNotice('Select an output device first.'); return; }
    const attempt = ++generation.current;
    setStarting(true); setNotice('');
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let player: SinkAudio | undefined;
    let graph: Awaited<ReturnType<typeof createProcessingGraph>> | undefined;
    const cleanup = () => {
      player?.pause();
      if (player) player.srcObject = null;
      graph?.disconnect();
      monitorGraph.current = undefined;
      stream?.getTracks().forEach(track => track.stop());
      if (context && context.state !== 'closed') void context.close().catch(() => {});
    };
    stop.current = cleanup;
    try {
      const { input, output: selectedOutput } = readAudioPreferences();
      const output = mode === 'route' ? routeOutput : selectedOutput;
      stream = await navigator.mediaDevices.getUserMedia({ audio: input ? { deviceId: { exact: input } } : true });
      void navigator.mediaDevices.enumerateDevices().then(devices =>
        setOutputs(devices.filter(d => d.kind === 'audiooutput' && d.deviceId !== 'default'))
      ).catch(() => {});
      if (attempt !== generation.current) { cleanup(); return; }
      context = new AudioContext();
      graph = await createProcessingGraph(context, context.createMediaStreamSource(stream), readProcessing());
      monitorGraph.current = graph;
      if (attempt !== generation.current) { cleanup(); return; }
      const destination = context.createMediaStreamDestination();
      graph.output.connect(destination);
      player = new Audio() as SinkAudio;
      player.srcObject = destination.stream;
      if (output && output !== 'default') {
        if (!player.setSinkId) throw new Error('Selected output routing is unavailable.');
        await player.setSinkId(output);
      }
      await context.resume();
      await player.play();
      if (attempt !== generation.current) { cleanup(); return; }
      setMonitoring(mode);
    } catch (error) {
      cleanup();
      if (attempt === generation.current) setNotice('Microphone monitoring failed: ' + String(error));
    } finally { if (attempt === generation.current) setStarting(false); }
  }
  return <section className="gcc-card space-y-5">
    <div><h2 className="text-xl font-bold">Audio processing</h2>
      <p className="text-sm opacity-75">Process your ONYX voice microphone and local monitor. Other applications use their own audio paths.</p></div>
    <div className="flex flex-wrap gap-2">
      {Object.entries(processingPresets).map(([name, preset]) =>
        <button key={name} className="gcc-btn" onClick={() => change(preset)}>{name} preset</button>)}
    </div>
    <label className="flex gap-2"><input type="checkbox" checked={settings.enabled}
      onChange={e => change({ ...settings, enabled: e.target.checked })} /> Enable microphone processing</label>
    <div className="grid gap-4 md:grid-cols-3">
      {(['low', 'mid', 'high'] as const).map(band => <label key={band} className="space-y-1">
        <span className="capitalize">{band} EQ · {settings[band]} dB</span>
        <input type="range" min={-12} max={12} value={settings[band]} onChange={e => change({ ...settings, [band]: Number(e.target.value), enabled: true })} />
      </label>)}
    </div>
    <div className="grid gap-4 md:grid-cols-2">
      <label className="space-y-1"><span className="flex gap-2"><input type="checkbox" checked={settings.gate}
        onChange={e => change({ ...settings, gate: e.target.checked, enabled: true })} /> Noise gate</span>
        <span>Threshold · {settings.threshold} dB</span>
        <input type="range" min={-80} max={-20} value={settings.threshold} onChange={e => change({ ...settings, threshold: Number(e.target.value), enabled: true })} />
      </label>
      <label className="space-y-1"><span className="flex gap-2"><input type="checkbox" checked={settings.compressor}
        onChange={e => change({ ...settings, compressor: e.target.checked, enabled: true })} /> Compressor</span>
        <span>Ratio · {settings.ratio}:1</span>
        <input type="range" min={1} max={12} step={0.5} value={settings.ratio} onChange={e => change({ ...settings, ratio: Number(e.target.value), enabled: true })} />
      </label>
    </div>
    <div className="space-y-2 border-t border-white/15 pt-4">
      <h3 className="font-semibold">Microphone monitoring</h3>
      <p className="text-sm opacity-75">Use headphones to avoid feedback. Monitoring plays locally through your selected speaker device.</p>
      <button className="gcc-btn" disabled={starting || monitoring === 'route'} onClick={() => void monitor('monitor')}>
        {starting ? 'Starting…' : monitoring === 'monitor' ? 'Stop monitoring' : 'Start monitoring'}</button>
    </div>
    <div className="space-y-2 border-t border-white/15 pt-4">
      <h3 className="font-semibold">Microphone routing</h3>
      <p className="text-sm opacity-75">Send the local microphone processing chain to an installed output endpoint, such as a virtual cable. Stop routing when finished.</p>
      <select className="gcc-control" aria-label="Routing output device" value={routeOutput} disabled={!!monitoring || starting}
        onChange={e => setRouteOutput(e.target.value)}>
        <option value="">Select output device</option>
        {outputs.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Output ${index + 1}`}</option>)}
      </select>
      <button className="gcc-btn" disabled={starting || monitoring === 'monitor' || (!routeOutput && !monitoring)}
        onClick={() => void monitor('route')}>{monitoring === 'route' ? 'Stop routing' : 'Start routing'}</button>
      <p className="text-xs opacity-75">Select an installed virtual audio device if needed. ONYX does not install drivers. Use Voice &amp; Devices to grant microphone permission and reveal device names.</p>
    </div>
    {notice && <p role="status" className="gcc-alert">{notice}</p>}
  </section>;
}
