export type Direction = 'left' | 'right' | 'up' | 'down';
export type NavRect = { x: number; y: number; width: number; height: number };

export function directionalTarget(origin: NavRect, candidates: NavRect[], direction: Direction): number {
  const x = origin.x + origin.width / 2;
  const y = origin.y + origin.height / 2;
  const horizontal = direction === 'left' || direction === 'right';
  const sign = direction === 'left' || direction === 'up' ? -1 : 1;
  let best = -1;
  let bestScore = Infinity;
  candidates.forEach((rect, index) => {
    const dx = rect.x + rect.width / 2 - x;
    const dy = rect.y + rect.height / 2 - y;
    const forward = (horizontal ? dx : dy) * sign;
    const cross = Math.abs(horizontal ? dy : dx);
    const score = forward + cross * 2.5;
    if (forward > 4 && score < bestScore) { best = index; bestScore = score; }
  });
  return best;
}

export function padDirection(buttons: boolean[], x: number, y: number): Direction | undefined {
  if (buttons[14] || x < -.6) return 'left';
  if (buttons[15] || x > .6) return 'right';
  if (buttons[12] || y < -.6) return 'up';
  if (buttons[13] || y > .6) return 'down';
  return undefined;
}
