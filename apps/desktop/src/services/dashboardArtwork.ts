import emberWarrior from '../assets/dashboard/ember-warrior.png';
import scarletBloom from '../assets/dashboard/scarlet-bloom.png';
import neonMask from '../assets/dashboard/neon-mask.png';
import nightOperators from '../assets/dashboard/night-operators.png';
import crimsonTemple from '../assets/dashboard/crimson-temple.png';
import autumnMaple from '../assets/dashboard/autumn-maple.png';

export const dashboardArtworks = [
  emberWarrior, scarletBloom, neonMask, nightOperators, crimsonTemple, autumnMaple,
];

/** Use the local calendar day so rotation stays stable across restarts and DST. */
export function dashboardArtworkIndex(date: Date, count = dashboardArtworks.length): number {
  if (count < 1) return 0;
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
  return ((day % count) + count) % count;
}

export function nextLocalMidnight(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
}
