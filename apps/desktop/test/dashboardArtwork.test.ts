import { describe, expect, it } from 'vitest';
import { dashboardArtworkIndex, dashboardArtworks, nextLocalMidnight } from '../src/services/dashboardArtwork';

describe('daily dashboard artwork', () => {
  it('visits every bundled background over a week', () => {
    const days = Array.from({ length: dashboardArtworks.length }, (_, day) =>
      dashboardArtworkIndex(new Date(2026, 11, 1 + day)));
    expect(new Set(days).size).toBe(dashboardArtworks.length);
    expect(new Set(dashboardArtworks).size).toBe(dashboardArtworks.length);
  });

  it('keeps the same image during a local day and changes on the next day', () => {
    const morning = new Date(2026, 11, 28, 8);
    const evening = new Date(2026, 11, 28, 23, 59);
    const tomorrow = new Date(2026, 11, 29, 0);
    expect(dashboardArtworks).toHaveLength(6);
    expect(dashboardArtworkIndex(morning)).toBe(dashboardArtworkIndex(evening));
    expect(dashboardArtworkIndex(tomorrow)).not.toBe(dashboardArtworkIndex(evening));
    expect(nextLocalMidnight(evening)).toBe(tomorrow.getTime());
  });
});
