class OnyxNoiseGate extends AudioWorkletProcessor {
  constructor() {
    super();
    this.enabled = false;
    this.threshold = -45;
    this.gain = 1;
    this.port.onmessage = ({ data }) => {
      this.enabled = data.enabled === true;
      if (Number.isFinite(data.threshold)) this.threshold = Math.max(-80, Math.min(-20, data.threshold));
    };
  }
  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    let energy = 0, count = 0;
    for (const channel of input) for (const sample of channel) { energy += sample * sample; count++; }
    const db = 20 * Math.log10(Math.max(0.00001, Math.sqrt(energy / Math.max(1, count))));
    const target = !this.enabled || db >= this.threshold ? 1 : 0;
    const coefficient = Math.exp(-1 / (sampleRate * (target > this.gain ? 0.005 : 0.12)));
    for (let i = 0; i < (output[0]?.length ?? 0); i++) {
      this.gain = target + coefficient * (this.gain - target);
      for (let c = 0; c < output.length; c++) output[c][i] = (input[c]?.[i] ?? input[0]?.[i] ?? 0) * this.gain;
    }
    return true;
  }
}
registerProcessor('onyx-noise-gate', OnyxNoiseGate);
