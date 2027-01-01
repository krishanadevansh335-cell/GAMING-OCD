import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

describe('noise gate worklet', () => {
  it('passes audio in bypass and attenuates silence when enabled', () => {
    let Gate: new () => { port: { onmessage: (event: { data: unknown }) => void }; process: (i: Float32Array[][], o: Float32Array[][]) => boolean };
    class Worklet { port = { onmessage: (_event: { data: unknown }) => {} }; }
    const script = readFileSync(new URL('../public/onyx-noise-gate.js', import.meta.url), 'utf8');
    runInNewContext(script, {
      AudioWorkletProcessor: Worklet, sampleRate: 48000,
      registerProcessor: (_name: string, constructor: typeof Gate) => { Gate = constructor; },
    });
    const gate = new Gate!();
    const input = new Float32Array(128).fill(0.1);
    const output = new Float32Array(128);
    gate.process([[input]], [[output]]);
    expect(output[127]).toBeCloseTo(0.1);
    gate.port.onmessage({ data: { enabled: true, threshold: -20 } });
    input.fill(0.01);
    for (let i = 0; i < 200; i++) gate.process([[input]], [[output]]);
    expect(output[127]).toBeLessThan(0.002);
    input.fill(0.5);
    for (let i = 0; i < 20; i++) gate.process([[input]], [[output]]);
    expect(output[127]).toBeGreaterThan(0.45);
  });
});
