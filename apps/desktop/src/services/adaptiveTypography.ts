import type { Game } from '../types/game';

export type DisplayFont = 'auto' | 'crazy-killer' | 'origami' | 'darkcastle' | 'metal-arhythmetic' | 'hackerchaos' | 'gobold-bold' | 'avalon' | 'toxico' | 'orbitron' | 'cinzel' | 'rajdhani' | 'rubik-glitch' | 'teko' | 'quicksand' | 'press-start-2p' | 'space-grotesk';

export const displayFonts: { id: DisplayFont; label: string; family: string }[] = [
  { id: 'auto', label: 'Automatic', family: '' },
  { id: 'crazy-killer', label: 'Soulslike · Crazy Killer / Permanent Marker', family: '"Crazy Killer", "GCC Permanent Marker", Impact, sans-serif' },
  { id: 'origami', label: 'Origami · Competitive sci-fi', family: 'Origami, "GCC Orbitron", sans-serif' },
  { id: 'darkcastle', label: 'Darkcastle · Dark fantasy', family: 'Darkcastle, "GCC Cinzel", Georgia, serif' },
  { id: 'metal-arhythmetic', label: 'Metal Arhythmetic · Mech', family: '"Metal Arhythmetic", "GCC Teko", Impact, sans-serif' },
  { id: 'hackerchaos', label: 'Hackerchaos · Digital', family: 'Hackerchaos, "GCC Rubik Glitch", monospace' },
  { id: 'gobold-bold', label: 'Gobold Bold · Action & sports', family: '"Gobold Bold", Gobold, "GCC Rajdhani", Impact, sans-serif' },
  { id: 'avalon', label: 'Avalon · Exploration', family: 'Avalon, "GCC Orbitron", sans-serif' },
  { id: 'toxico', label: 'Toxico · Racing', family: 'Toxico, "GCC Rajdhani", Impact, sans-serif' },
  { id: 'orbitron', label: 'Orbitron · Cyberpunk', family: '"GCC Orbitron", "Arial Narrow", sans-serif' },
  { id: 'cinzel', label: 'Cinzel · RPG & medieval', family: '"GCC Cinzel", Georgia, serif' },
  { id: 'rajdhani', label: 'Rajdhani · Racing', family: '"GCC Rajdhani", Impact, sans-serif' },
  { id: 'rubik-glitch', label: 'Rubik Glitch · Horror', family: '"GCC Rubik Glitch", Impact, sans-serif' },
  { id: 'teko', label: 'Teko · FPS', family: '"GCC Teko", "Arial Narrow", sans-serif' },
  { id: 'quicksand', label: 'Quicksand · Relaxed', family: '"GCC Quicksand", "Segoe UI", sans-serif' },
  { id: 'press-start-2p', label: 'Press Start 2P · Retro', family: '"GCC Press Start", Consolas, monospace' },
  { id: 'space-grotesk', label: 'GCC display', family: '"Space Grotesk", "Segoe UI", sans-serif' },
];

export interface TypographyPreferences { enabled: boolean; overrides: Record<string, DisplayFont> }
const storageKey = 'gaming-ocd.adaptive-typography.v1';
const validFonts = new Set(displayFonts.map(font => font.id));

export function readTypographyPreferences(): TypographyPreferences {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    const overrides = Object.fromEntries(Object.entries(value.overrides ?? {})
      .filter(([id, font]) => typeof id === 'string' && validFonts.has(font as DisplayFont))
      .map(([id, font]) => [id, font as DisplayFont]));
    return { enabled: value.enabled !== false, overrides };
  } catch { return { enabled: true, overrides: {} }; }
}

export function saveTypographyPreferences(value: TypographyPreferences): void {
  try { localStorage.setItem(storageKey, JSON.stringify(value)); } catch { /* Local preferences are optional. */ }
}

export function inferDisplayFont(game: Pick<Game, 'title' | 'metadata'>): DisplayFont {
  const title = game.title.toLocaleLowerCase();
  if (/elden ring|dark souls|sekiro|lies of p|hollow knight|nioh|cuphead|dead cells/.test(title)) return 'crazy-killer';
  if (/valorant|cyberpunk 2077|ghostrunner|titanfall 2|the finals|apex legends|armored core vi|mirror['’]?s edge/.test(title)) return 'origami';
  if (/forza|gran turismo|need for speed|assetto corsa/.test(title)) return 'toxico';
  if (/mechwarrior|mechassault/.test(title)) return 'metal-arhythmetic';
  if (/dark fantasy|dragon['’]?s dogma|diablo|baldur['’]?s gate/.test(title)) return 'darkcastle';
  if (/watch dogs|hacknet|t[ao]r alt|hacking/.test(title)) return 'hackerchaos';
  if (/resident evil|silent hill|outlast|amnesia/.test(title)) return 'rubik-glitch';
  if (/apex legends|counter.strike|valorant|call of duty|battlefield/.test(title)) return 'teko';
  const genres = (game.metadata?.genres ?? []).join(' ').toLocaleLowerCase();
  if (/cyberpunk/.test(title) || /cyberpunk/.test(genres)) return 'orbitron';
  if (/racing|racer|motorsport|rally/.test(genres)) return 'toxico';
  if (/horror|survival horror/.test(genres)) return 'rubik-glitch';
  if (/first-person shooter|fps|shooter/.test(genres)) return 'teko';
  if (/relaxing|casual|simulation/.test(genres)) return 'quicksand';
  if (/sports/.test(genres)) return 'gobold-bold';
  if (/exploration|space exploration/.test(genres)) return 'avalon';
  if (/retro|pixel|platformer/.test(genres)) return 'press-start-2p';
  if (/role-playing|rpg|adventure/.test(genres)) return 'cinzel';
  return 'space-grotesk';
}

export function displayFontForGame(game: Pick<Game, 'id' | 'title' | 'metadata'>, preferences = readTypographyPreferences()): string | undefined {
  if (!preferences.enabled) return undefined;
  const chosen = preferences.overrides[game.id] ?? 'auto';
  return displayFonts.find(item => item.id === (chosen === 'auto' ? inferDisplayFont(game) : chosen))?.family || undefined;
}
