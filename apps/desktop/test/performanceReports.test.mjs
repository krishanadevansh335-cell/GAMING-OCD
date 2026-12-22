import { describe, expect, it } from 'vitest';
import { previousGameBenchmark } from '../src/services/performanceReports.mjs';

describe('previousGameBenchmark', () => {
  it('compares only earlier sessions of the same game', () => {
    const current = { game_id: 'a', created_at: '2026-03-03T12:00:00Z' };
    const previous = { game_id: 'a', created_at: '2026-03-02T12:00:00Z' };
    expect(previousGameBenchmark([
      current, { game_id: 'b', created_at: '2026-03-03T11:00:00Z' },
      { game_id: 'a', created_at: '2026-03-01T12:00:00Z' }, previous,
    ], current)).toBe(previous);
  });
  it('returns no comparison for missing or invalid timestamps', () => {
    expect(previousGameBenchmark([], { game_id: 'a', created_at: 'invalid' })).toBeUndefined();
  });
});
