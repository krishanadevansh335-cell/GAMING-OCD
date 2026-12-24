import { create } from 'zustand';
import { type DisplayFont, type TypographyPreferences, readTypographyPreferences, saveTypographyPreferences } from '../services/adaptiveTypography';

export type ColorTheme = 'emerald-black' | 'wine-red-beige';
const themeKey = 'gaming-ocd.color-theme.v1';
function readTheme(): ColorTheme {
  try { return localStorage.getItem(themeKey) === 'wine-red-beige' ? 'wine-red-beige' : 'emerald-black'; }
  catch { return 'emerald-black'; }
}

interface AppearanceState {
  theme: ColorTheme;
  typography: TypographyPreferences;
  setTheme: (theme: ColorTheme) => void;
  setAdaptive: (enabled: boolean) => void;
  setGameFont: (gameId: string, font: DisplayFont) => void;
}

export const useAppearanceStore = create<AppearanceState>((set, get) => ({
  theme: readTheme(),
  typography: readTypographyPreferences(),
  setTheme: theme => {
    try { localStorage.setItem(themeKey, theme); } catch { /* Storage may be unavailable. */ }
    set({ theme });
  },
  setAdaptive: enabled => {
    const typography = { ...get().typography, enabled };
    saveTypographyPreferences(typography);
    set({ typography });
  },
  setGameFont: (gameId, font) => {
    const typography = { ...get().typography, overrides: { ...get().typography.overrides } };
    if (font === 'auto') delete typography.overrides[gameId];
    else typography.overrides[gameId] = font;
    saveTypographyPreferences(typography);
    set({ typography });
  },
}));
