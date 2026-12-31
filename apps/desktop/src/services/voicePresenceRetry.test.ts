import { afterEach, describe, expect, it, vi } from 'vitest';
import { isTemporaryVoiceError, retryDelay, retryVoicePresence } from './voicePresenceRetry';
import { VoiceGate } from '../features/voice/voiceSensitivity';

afterEach(() => vi.useRealTimers());
describe('voice presence retry', () => {
  it('recovers from a temporary failure', async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockRejectedValueOnce('Voice temporarily unavailable; retry-after=0.').mockResolvedValueOnce({ rooms: [] });
    const retry = vi.fn();
    const result = retryVoicePresence(request, new AbortController().signal, retry);
    await vi.runAllTimersAsync();
    await expect(result).resolves.toEqual({ rooms: [] });
    expect(request).toHaveBeenCalledTimes(2);
    expect(retry).toHaveBeenCalledTimes(1);
  });
  it('stops after three attempts', async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockRejectedValue('Voice temporarily unavailable; retry-after=0.');
    const result = retryVoicePresence(request, new AbortController().signal, vi.fn()).catch(e => e);
    await vi.runAllTimersAsync();
    await result;
    expect(request).toHaveBeenCalledTimes(3);
  });
  it('does not retry authentication or permission errors', async () => {
    for (const error of ['Your session expired. Sign in again.', 'You do not have access to this voice room.']) {
      const request = vi.fn().mockRejectedValue(error);
      await expect(retryVoicePresence(request, new AbortController().signal, vi.fn())).rejects.toBe(error);
      expect(request).toHaveBeenCalledTimes(1);
      expect(isTemporaryVoiceError(error)).toBe(false);
    }
  });
  it('cancels a pending backoff', async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const request = vi.fn().mockRejectedValue('Voice connection failed.');
    const result = retryVoicePresence(request, controller.signal, () => controller.abort()).catch(e => e);
    await vi.runAllTimersAsync();
    await result;
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('does not retry a timeout after cancellation', async () => {
    const controller = new AbortController();
    const request = vi.fn(async () => { controller.abort(); return { rooms: [] }; });
    await expect(retryVoicePresence(request, controller.signal, vi.fn())).rejects.toThrow('Cancelled');
    expect(request).toHaveBeenCalledTimes(1);
  });
  it('honors retry-after and bounds retry attempts', () => {
    expect(retryDelay(0, 'Voice temporarily unavailable; retry-after=20.', () => 0)).toBe(20000);
  });
});
describe('voice sensitivity', () => {
  it('opens above threshold, holds through short pauses and closes', () => {
    const gate = new VoiceGate();
    expect(gate.update(-80, 0, 'manual', -45).open).toBe(false);
    expect(gate.update(-20, 30, 'manual', -45).open).toBe(true);
    expect(gate.update(-80, 100, 'manual', -45).open).toBe(true);
    expect(gate.update(-90, 500, 'manual', -45).open).toBe(false);
  });
  it('uses manual threshold and supports continuous mode', () => {
    expect(new VoiceGate().update(-40, 0, 'manual', -20).open).toBe(false);
    expect(new VoiceGate().update(-90, 0, 'continuous', -45).open).toBe(true);
    expect(Number.isFinite(new VoiceGate().update(-60, 0, 'automatic', -45).threshold)).toBe(true);
  });
});
