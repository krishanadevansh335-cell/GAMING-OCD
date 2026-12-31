class LoopbackPocProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.queue = [];
    this.frames = 0;
    this.offset = 0;
    this.started = false;
    this.underruns = 0;
    this.dropped = 0;
    this.samplesSinceReport = 0;
    this.port.onmessage = ({ data }) => {
      const samples = new Int16Array(data);
      this.queue.push(samples);
      this.frames += samples.length / 2;
      while (this.frames > 4410 && this.queue.length > 1) {
        const frames = (this.queue.shift().length - this.offset) / 2;
        this.frames -= frames;
        this.dropped += frames;
        this.offset = 0;
      }
    };
  }

  process(_inputs, [[left, right]]) {
    if (!left || !right) return true;
    if (!this.started && this.frames >= 1323) this.started = true;
    if (this.started) {
      for (let frame = 0; frame < left.length; frame++) {
        const packet = this.queue[0];
        if (!packet) {
          this.started = false;
          this.underruns++;
          break;
        }
        left[frame] = packet[this.offset++] / 32768;
        right[frame] = packet[this.offset++] / 32768;
        this.frames--;
        if (this.offset === packet.length) {
          this.queue.shift();
          this.offset = 0;
        }
      }
    }
    this.samplesSinceReport += left.length;
    if (this.samplesSinceReport >= sampleRate) {
      this.samplesSinceReport = 0;
      this.port.postMessage({ underruns: this.underruns, dropped: this.dropped, queuedMs: this.frames * 1000 / sampleRate });
    }
    return true;
  }
}

registerProcessor('loopback-poc', LoopbackPocProcessor);
