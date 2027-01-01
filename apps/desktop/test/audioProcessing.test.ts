import { describe, expect, it } from 'vitest';
import { normalizeProcessing, processingPresets } from '../src/services/audioProcessing';

describe('audio processing settings', () => {
  it('defaults to bypass and bounds invalid settings', () => {
    expect(normalizeProcessing().enabled).toBe(false);
    expect(normalizeProcessing({ enabled: true, low: 100, mid: -100, high: NaN, threshold: 1, ratio: 40 }))
      .toMatchObject({ enabled: true, low: 12, mid: -12, high: 0, threshold: -20, ratio: 12 });
  });
  it('provides an explicit streaming preset', () => {
    expect(processingPresets.Streaming).toMatchObject({ enabled: true, gate: true, compressor: true });
    expect(processingPresets.Off.enabled).toBe(false);
  });
});
