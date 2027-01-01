export interface AudioProcessing {
  enabled: boolean;
  low: number;
  mid: number;
  high: number;
  gate: boolean;
  threshold: number;
  compressor: boolean;
  ratio: number;
}

export const processingPresets: Record<string, AudioProcessing> = {
  Off: { enabled: false, low: 0, mid: 0, high: 0, gate: false, threshold: -45, compressor: false, ratio: 3 },
  Voice: { enabled: true, low: -2, mid: 2, high: 1, gate: true, threshold: -48, compressor: true, ratio: 3 },
  Streaming: { enabled: true, low: -1, mid: 2, high: 2, gate: true, threshold: -45, compressor: true, ratio: 4 },
};
const key = 'onyx.audio.processing.v1';
export const processingEvent = 'onyx-audio-processing';
const bounded = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;

export function normalizeProcessing(value: Partial<AudioProcessing> = {}): AudioProcessing {
  return {
    enabled: value.enabled === true, low: bounded(value.low, -12, 12, 0),
    mid: bounded(value.mid, -12, 12, 0), high: bounded(value.high, -12, 12, 0),
    gate: value.gate === true, threshold: bounded(value.threshold, -80, -20, -45),
    compressor: value.compressor === true, ratio: bounded(value.ratio, 1, 12, 3),
  };
}
export function readProcessing(): AudioProcessing {
  try { return normalizeProcessing(JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}); }
  catch { return normalizeProcessing(); }
}
export function saveProcessing(value: AudioProcessing) {
  const next = normalizeProcessing(value);
  localStorage.setItem(key, JSON.stringify(next));
  window.dispatchEvent(new Event(processingEvent));
}

const gateModules = new WeakMap<AudioContext, Promise<void>>();
export async function createProcessingGraph(context: AudioContext, source: AudioNode, settings: AudioProcessing) {
  const low = context.createBiquadFilter();
  low.type = 'lowshelf'; low.frequency.value = 250;
  const mid = context.createBiquadFilter();
  mid.type = 'peaking'; mid.frequency.value = 1000; mid.Q.value = 0.8;
  const high = context.createBiquadFilter();
  high.type = 'highshelf'; high.frequency.value = 4000;
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -18; compressor.knee.value = 6;
  compressor.attack.value = 0.01; compressor.release.value = 0.2;
  let module = gateModules.get(context);
  if (!module) {
    module = context.audioWorklet.addModule(`${import.meta.env.BASE_URL}onyx-noise-gate.js`);
    gateModules.set(context, module);
  }
  await module;
  const gate = new AudioWorkletNode(context, 'onyx-noise-gate');
  const output = context.createGain();
  source.connect(low).connect(mid).connect(high).connect(gate).connect(compressor).connect(output);
  const update = (next: AudioProcessing) => {
    const now = context.currentTime;
    low.gain.setTargetAtTime(next.enabled ? next.low : 0, now, 0.02);
    mid.gain.setTargetAtTime(next.enabled ? next.mid : 0, now, 0.02);
    high.gain.setTargetAtTime(next.enabled ? next.high : 0, now, 0.02);
    compressor.ratio.setTargetAtTime(next.enabled && next.compressor ? next.ratio : 1, now, 0.02);
    gate.port.postMessage({ enabled: next.enabled && next.gate, threshold: next.threshold });
  };
  update(settings);
  return { output, update, disconnect: () => {
    source.disconnect(); low.disconnect(); mid.disconnect(); high.disconnect();
    gate.disconnect(); gate.port.close(); compressor.disconnect(); output.disconnect();
  } };
}
