import { describe, expect, it } from 'vitest';
import { directionalTarget, padDirection } from '../src/pages/Console/consoleNavigation';
import { createFullscreenSession } from '../src/pages/Console/fullscreenSession';

const rect = (x: number, y: number) => ({ x, y, width: 100, height: 80 });

describe('console navigation', () => {
  it('moves to the closest aligned control in the requested direction', () => {
    const candidates = [rect(120, 100), rect(150, 0), rect(-120, 0)];
    expect(directionalTarget(rect(0, 0), candidates, 'right')).toBe(1);
    expect(directionalTarget(rect(0, 0), candidates, 'left')).toBe(2);
  });

  it('does not wrap when there is no control in that direction', () => {
    expect(directionalTarget(rect(0, 0), [rect(120, 0)], 'up')).toBe(-1);
    expect(directionalTarget(rect(0, 0), [], 'down')).toBe(-1);
  });

  it('supports standard D-pad and dead-zoned stick input', () => {
    const buttons = Array<boolean>(16).fill(false);
    expect(padDirection(buttons, .3, -.4)).toBeUndefined();
    expect(padDirection(buttons, .8, 0)).toBe('right');
    buttons[12] = true;
    expect(padDirection(buttons, 0, 0)).toBe('up');
    buttons[12] = false;
    buttons[13] = true;
    expect(padDirection(buttons, 0, 0)).toBe('down');
  });
});

describe('console fullscreen session', () => {
  it('serializes rapid enter and exit and restores the original state', async () => {
    let fullscreen = false;
    const changes: boolean[] = [];
    const session = createFullscreenSession(() => ({
      isFullscreen: async () => fullscreen,
      setFullscreen: async value => { changes.push(value); fullscreen = value; },
    }));
    await Promise.all([session.enter(), session.enter(), session.exit()]);
    expect(changes).toEqual([true, false]);
    expect(fullscreen).toBe(false);
  });

  it('preserves an already fullscreen window', async () => {
    let fullscreen = true;
    const session = createFullscreenSession(() => ({
      isFullscreen: async () => fullscreen,
      setFullscreen: async value => { fullscreen = value; },
    }));
    await session.enter();
    await session.exit();
    expect(fullscreen).toBe(true);
  });

  it('allows retry after a failed restore', async () => {
    let fail = true;
    const session = createFullscreenSession(() => ({
      isFullscreen: async () => false,
      setFullscreen: async value => { if (!value && fail) throw new Error('restore failed'); },
    }));
    await session.enter();
    await expect(session.exit()).rejects.toThrow('restore failed');
    fail = false;
    await expect(session.exit()).resolves.toBeUndefined();
  });
});
