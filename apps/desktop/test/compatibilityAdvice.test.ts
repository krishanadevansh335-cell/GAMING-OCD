import { describe, expect, it } from 'vitest';
import { compatibilityAdvice, type CompatibilityRecord } from '../src/pages/Compatibility/CompatibilityEvidence';

const record = (platform: string, status: string, source = 'ProtonDB'): CompatibilityRecord => ({
  game_id: 'test', platform, status, source, source_url: null, checked_at: '2026-01-01',
});

describe('compatibility advice', () => {
  it('does not infer Windows-only support from a low Proton tier', () => {
    expect(compatibilityAdvice([record('Linux / Proton', 'Borked')]).os).toContain('unavailable');
  });
  it('suggests trying Linux for positive community reports', () => {
    expect(compatibilityAdvice([record('Linux / Proton', 'Gold')]).os).toContain('Linux');
  });
  it('uses explicit platform evidence and preserves reviewed version', () => {
    const result = compatibilityAdvice([
      record('Platform evidence', 'Windows required', 'User-reviewed ProtonDB report'),
      record('Proton version', 'Proton 9.0', 'User-reviewed ProtonDB report'),
    ]);
    expect(result.os).toContain('Windows recommended');
    expect(result.version).toBe('Proton 9.0');
  });
  it('does not invent a Proton version from a tier', () => {
    expect(compatibilityAdvice([record('Linux / Proton', 'Platinum')]).version).toBeUndefined();
  });
});
