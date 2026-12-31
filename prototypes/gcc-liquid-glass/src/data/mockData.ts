export type ThemeMode = 'wine' | 'emerald' | 'adaptive';
export type ViewMode = 'desktop' | 'console';

export type PageId =
  | 'home'
  | 'library'
  | 'discover'
  | 'social'
  | 'platforms'
  | 'performance'
  | 'streaming'
  | 'audio'
  | 'downloads'
  | 'compatibility'
  | 'settings'
  | 'login'
  | 'notifications'
  | 'game-details';

export interface AppearanceSettings {
  glassEnabled: boolean;
  glassOpacity: number; // 0.15 - 0.35
  blurPx: number; // 0 - 36
  reflectionIntensity: number; // 0 - 0.45
  bgBrightness: number; // 0.45 - 1.1
  ambientIntensity: number; // 0 - 1
  dynamicAccents: boolean;
  animationIntensity: 'full' | 'subtle' | 'off';
  cornerRadius: number; // 16 - 32
  rotationIntervalSec: number; // 10 - 90
  rotationPaused: boolean;
  reducedTransparency: boolean;
  performanceMode: boolean;
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  glassEnabled: true,
  glassOpacity: 0.24,
  blurPx: 26,
  reflectionIntensity: 0.24,
  bgBrightness: 0.84,
  ambientIntensity: 0.72,
  dynamicAccents: true,
  animationIntensity: 'full',
  cornerRadius: 24,
  rotationIntervalSec: 30,
  rotationPaused: false,
  reducedTransparency: false,
  performanceMode: false,
};

export interface SampleGame {
  id: string;
  title: string;
  subtitle: string;
  genre: string;
  storefront: 'Steam' | 'Epic' | 'Heroic' | 'GOG';
  installed: boolean;
  favorite: boolean;
  progress: number;
  lastPlayed: string;
  hours: number;
  sizeGb: number;
  fontClass: 'font-soulslike' | 'font-futuristic' | 'font-cyber' | 'font-minimal-sci';
  artwork: string;
  artFilter: string;
  description: string;
  windows: 'Verified' | 'Playable';
  bazzite: 'Platinum' | 'Gold' | 'Broken' | 'Unknown';
  antiCheat: string;
  /** Adaptive Glass theme palette extracted from this game's mood */
  palette: {
    bg: string;
    surfaceRgb: string;
    elevatedRgb: string;
    accent: string;
    accent2: string;
    accentInk: string;
    ambient1: string;
    ambient2: string;
    borderRgb: string;
  };
}

export const SAMPLE_GAMES: SampleGame[] = [
  {
    id: 'elden-echoes',
    title: 'Elden Echoes',
    subtitle: 'Dark Gold & Burgundy · Sample Soulslike',
    genre: 'Soulslike RPG',
    storefront: 'Steam',
    installed: true,
    favorite: true,
    progress: 68,
    lastPlayed: '1h ago',
    hours: 118.4,
    sizeGb: 64.2,
    fontClass: 'font-soulslike',
    artwork: '/art/hero-forest-crimson.jpg',
    artFilter: 'brightness(0.95) contrast(1.08) saturate(1.1)',
    description: 'Traverse fog-shrouded cathedrals and shattered citadels in a punishing dark fantasy world.',
    windows: 'Verified',
    bazzite: 'Platinum',
    antiCheat: 'EAC (Linux Enabled)',
    palette: {
      bg: '#1A0B0F',
      surfaceRgb: '52, 22, 28',
      elevatedRgb: '78, 34, 42',
      accent: '#D4A657',
      accent2: '#F3DFC5',
      accentInk: '#1A0D05',
      ambient1: 'rgba(212, 166, 87, 0.34)',
      ambient2: 'rgba(132, 32, 54, 0.36)',
      borderRgb: '243, 223, 197',
    },
  },
  {
    id: 'cyberpulse',
    title: 'Cyberpulse 2077',
    subtitle: 'Yellow & Electric Purple · Sample Action RPG',
    genre: 'Cyberpunk',
    storefront: 'GOG',
    installed: true,
    favorite: true,
    progress: 44,
    lastPlayed: 'Yesterday',
    hours: 52.1,
    sizeGb: 78.6,
    fontClass: 'font-cyber',
    artwork: '/art/wave-forest-crimson.jpg',
    artFilter: 'brightness(0.9) contrast(1.22) hue-rotate(-35deg) saturate(1.4)',
    description: 'High-stakes netrunning and neon skyline chases across a rain-drenched megacity.',
    windows: 'Verified',
    bazzite: 'Gold',
    antiCheat: 'None',
    palette: {
      bg: '#120A1E',
      surfaceRgb: '40, 20, 62',
      elevatedRgb: '58, 28, 88',
      accent: '#FACC15',
      accent2: '#C084FC',
      accentInk: '#150B02',
      ambient1: 'rgba(250, 204, 21, 0.28)',
      ambient2: 'rgba(168, 85, 247, 0.36)',
      borderRgb: '233, 213, 255',
    },
  },
  {
    id: 'crimson-ronin',
    title: 'Crimson Ronin',
    subtitle: 'Crimson & Charcoal · Sample Open World',
    genre: 'Action Adventure',
    storefront: 'Steam',
    installed: true,
    favorite: false,
    progress: 81,
    lastPlayed: '2 days ago',
    hours: 67.8,
    sizeGb: 59.0,
    fontClass: 'font-soulslike',
    artwork: '/art/social-pine-mist.jpg',
    artFilter: 'brightness(0.84) contrast(1.16) sepia(0.18) saturate(1.15)',
    description: 'Master blade duels beneath drifting embers and storm-swept mountain shrines.',
    windows: 'Verified',
    bazzite: 'Platinum',
    antiCheat: 'None',
    palette: {
      bg: '#130D0E',
      surfaceRgb: '42, 24, 27',
      elevatedRgb: '64, 32, 36',
      accent: '#DC2626',
      accent2: '#F5E6D3',
      accentInk: '#FFF8F0',
      ambient1: 'rgba(220, 38, 38, 0.32)',
      ambient2: 'rgba(82, 82, 91, 0.32)',
      borderRgb: '245, 230, 211',
    },
  },
  {
    id: 'horizon-apex',
    title: 'Horizon Apex',
    subtitle: 'Blue & Warm Orange · Sample Racing',
    genre: 'Racing',
    storefront: 'Epic',
    installed: true,
    favorite: false,
    progress: 57,
    lastPlayed: '4 days ago',
    hours: 39.2,
    sizeGb: 92.4,
    fontClass: 'font-futuristic',
    artwork: '/art/discover-valley.jpg',
    artFilter: 'brightness(0.92) contrast(1.12) hue-rotate(28deg) saturate(1.25)',
    description: 'Carve coastal twilight highways and alpine switchbacks at 320 km/h.',
    windows: 'Verified',
    bazzite: 'Gold',
    antiCheat: 'None',
    palette: {
      bg: '#09111E',
      surfaceRgb: '18, 38, 66',
      elevatedRgb: '28, 56, 94',
      accent: '#FB923C',
      accent2: '#7DD3FC',
      accentInk: '#1A0D02',
      ambient1: 'rgba(56, 189, 248, 0.3)',
      ambient2: 'rgba(251, 146, 60, 0.28)',
      borderRgb: '186, 230, 253',
    },
  },
  {
    id: 'vanguard-strike',
    title: 'Vanguard Strike',
    subtitle: 'Coral & Dark Navy · Sample Tactical FPS',
    genre: 'Tactical Shooter',
    storefront: 'Epic',
    installed: false,
    favorite: true,
    progress: 0,
    lastPlayed: 'Not installed',
    hours: 94.5,
    sizeGb: 46.0,
    fontClass: 'font-minimal-sci',
    artwork: '/art/discover-valley.jpg',
    artFilter: 'brightness(0.84) contrast(1.16) hue-rotate(-12deg) saturate(1.1)',
    description: 'Precision 5v5 tactical arena play with crisp gunplay and agent abilities.',
    windows: 'Playable',
    bazzite: 'Broken',
    antiCheat: 'Kernel Anti-Cheat (Windows Only)',
    palette: {
      bg: '#0B1220',
      surfaceRgb: '22, 34, 58',
      elevatedRgb: '34, 48, 78',
      accent: '#FF4655',
      accent2: '#E2E8F0',
      accentInk: '#FFF8F0',
      ambient1: 'rgba(255, 70, 85, 0.3)',
      ambient2: 'rgba(30, 58, 138, 0.36)',
      borderRgb: '226, 232, 240',
    },
  },
];

export const SAMPLE_FRIENDS = [
  { id: 'f1', name: 'Kaelen', initials: 'KA', status: 'in-game' as const, game: 'Elden Echoes' },
  { id: 'f2', name: 'Mira', initials: 'MI', status: 'in-game' as const, game: 'Vanguard Strike' },
  { id: 'f3', name: 'Soren', initials: 'SO', status: 'online' as const, game: 'Voice: Raid Prep' },
  { id: 'f4', name: 'Tessa', initials: 'TE', status: 'online' as const, game: 'Horizon Apex' },
  { id: 'f5', name: 'Devon', initials: 'DE', status: 'away' as const, game: 'Away · 14m' },
];

export const SAMPLE_GROUP_CHAT = [
  { id: 'g1', author: 'Kaelen', time: '22:41', text: 'Liquid Glass wine theme hits so clean.' },
  { id: 'g2', author: 'Mira', time: '22:43', text: 'Queueing Vanguard in 5, hop in Raid Prep!' },
  { id: 'g3', author: 'Soren', time: '22:45', text: 'Opus voice room live · 48kHz.' },
];

export const SAMPLE_DOWNLOADS = [
  { id: 'd1', title: 'Horizon Apex — High-Res Pack', progress: 78, speed: '64.5 MB/s', size: '7.2 / 9.2 GB' },
  { id: 'd2', title: 'Vanguard Strike — Preload', progress: 24, speed: '38.1 MB/s', size: '11.0 / 46.0 GB' },
];

export const SAMPLE_NOTIFICATIONS = [
  { id: 'n1', title: 'Party Invite from Mira', detail: 'Vanguard Strike · 5v5 Competitive', time: 'Just now', unread: true },
  { id: 'n2', title: 'Benchmark Saved', detail: 'Elden Echoes · 138.4 avg FPS (sample)', time: '14m ago', unread: true },
  { id: 'n3', title: 'Update Complete', detail: 'Cyberpulse 2077 · Hotfix v2.1 (sample)', time: '2h ago', unread: false },
];

export const SAMPLE_TRACKS = [
  { title: 'Ember Cathedral', artist: 'GCC Sample Audio', duration: '3:42' },
  { title: 'Neon Rain Loop', artist: 'GCC Sample Audio', duration: '4:18' },
  { title: 'Midnight Highway', artist: 'GCC Sample Audio', duration: '3:15' },
];

export const SAMPLE_PLATFORMS = [
  { id: 'Steam', name: 'Steam', status: 'Connected', note: 'Local VDF/ACF discovery + steam:// launch', count: '42 games (sample)' },
  { id: 'Epic', name: 'Epic Games', status: 'Local Only', note: 'Windows manifest scanning; live launch check pending', count: '18 games (sample)' },
  { id: 'Heroic', name: 'Heroic Launcher', status: 'Not Detected', note: 'Optional Epic/GOG/Amazon cache integration', count: '11 games (sample)' },
  { id: 'GOG', name: 'GOG Galaxy', status: 'Planned', note: 'Standalone adapter planned beyond Heroic cache', count: '9 games (sample)' },
];
