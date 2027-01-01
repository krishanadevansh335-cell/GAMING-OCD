import { describe, expect, it } from 'vitest';
import { preferredGamepad } from '../src/services/devicePreferences';
import { padDirection } from '../src/pages/Console/consoleNavigation';

describe('device preferences', () => {
  it('selects the preferred connected controller and falls back when absent', () => {
    const first = { id: 'first', connected: true } as Gamepad;
    const second = { id: 'second', connected: true } as Gamepad;
    expect(preferredGamepad([null, first, second], 'second')).toBe(second);
    expect(preferredGamepad([first, second], 'missing')).toBe(first);
    expect(preferredGamepad([null], '')).toBeUndefined();
  });
  it('applies the configured stick threshold while preserving D-pad navigation', () => {
    expect(padDirection([], .7, 0, .8)).toBeUndefined();
    expect(padDirection([], .7, 0, .5)).toBe('right');
    const buttons = Array<boolean>(16).fill(false); buttons[12] = true;
    expect(padDirection(buttons, 0, 0, .9)).toBe('up');
  });
});
