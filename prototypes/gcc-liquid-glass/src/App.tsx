import React, { useEffect, useState } from 'react';
import {
  DEFAULT_APPEARANCE,
  SAMPLE_GAMES,
  SAMPLE_GROUP_CHAT,
  SAMPLE_NOTIFICATIONS,
  type AppearanceSettings,
  type PageId,
  type SampleGame,
  type ThemeMode,
  type ViewMode,
} from './data/mockData';
import { WallpaperStage } from './components/Glass';
import { DesktopShell } from './components/DesktopShell';
import { ConsoleMode } from './components/ConsoleMode';
import { HomeView } from './components/HomeView';
import {
  AudioView,
  CompatibilityView,
  DiscoverView,
  DownloadsView,
  GameDetailsView,
  LibraryView,
  LoginView,
  NotificationsView,
  PerformanceView,
  PlatformsView,
  SocialView,
  StreamingView,
} from './components/SecondaryViews';
import { SettingsAppearanceView } from './components/SettingsAppearanceView';

const THEME_ORDER: ThemeMode[] = ['wine', 'emerald', 'adaptive'];

export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const t = new URLSearchParams(window.location.search).get('theme');
    return t === 'emerald' || t === 'adaptive' ? t : 'wine';
  });
  const [mode, setMode] = useState<ViewMode>(() =>
    new URLSearchParams(window.location.search).get('mode') === 'console' ? 'console' : 'desktop',
  );
  const [page, setPage] = useState<PageId>(() => {
    const p = new URLSearchParams(window.location.search).get('page') as PageId | null;
    return p || 'home';
  });

  const [selectedId, setSelectedId] = useState(() => {
    const g = new URLSearchParams(window.location.search).get('game');
    return SAMPLE_GAMES.some((x) => x.id === g) ? g! : SAMPLE_GAMES[0].id;
  });
  const [appearance, setAppearance] = useState<AppearanceSettings>(DEFAULT_APPEARANCE);
  const [customWallpaper, setCustomWallpaper] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [socialOpen, setSocialOpen] = useState(true);
  const [search, setSearch] = useState('');
  const [groupMessages, setGroupMessages] = useState(SAMPLE_GROUP_CHAT);
  const [toast, setToast] = useState<string | null>(null);

  const selectedGame = SAMPLE_GAMES.find((g) => g.id === selectedId) ?? SAMPLE_GAMES[0];
  const systemReduced =
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const reducedMotion = systemReduced || appearance.animationIntensity === 'off';

  // Apply theme + live Liquid Glass CSS variables
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.style.setProperty('--lg-blur', `${appearance.performanceMode ? 12 : appearance.blurPx}px`);
    root.style.setProperty('--lg-opacity', String(appearance.glassOpacity));
    root.style.setProperty('--lg-reflection', String(appearance.reflectionIntensity));
    root.style.setProperty('--lg-radius-card', `${appearance.cornerRadius}px`);
    root.style.setProperty('--lg-radius-panel', `${Math.min(36, appearance.cornerRadius + 6)}px`);
    root.style.setProperty(
      '--lg-anim-ms',
      appearance.animationIntensity === 'off' ? '0ms' : appearance.animationIntensity === 'subtle' ? '150ms' : '260ms',
    );

    if (theme === 'adaptive' && appearance.dynamicAccents) {
      const p = selectedGame.palette;
      root.style.setProperty('--lg-bg', p.bg);
      root.style.setProperty('--lg-surface-rgb', p.surfaceRgb);
      root.style.setProperty('--lg-elevated-rgb', p.elevatedRgb);
      root.style.setProperty('--lg-accent', p.accent);
      root.style.setProperty('--lg-accent-2', p.accent2);
      root.style.setProperty('--lg-accent-ink', p.accentInk);
      root.style.setProperty('--lg-ambient-1', p.ambient1);
      root.style.setProperty('--lg-ambient-2', p.ambient2);
      root.style.setProperty('--lg-border-rgb', p.borderRgb);
      root.style.setProperty('--lg-accent-soft', `color-mix(in srgb, ${p.accent} 22%, transparent)`);
    } else {
      ['--lg-bg', '--lg-surface-rgb', '--lg-elevated-rgb', '--lg-accent', '--lg-accent-2', '--lg-accent-ink', '--lg-ambient-1', '--lg-ambient-2', '--lg-border-rgb', '--lg-accent-soft'].forEach((k) =>
        root.style.removeProperty(k),
      );
    }
  }, [theme, appearance, selectedGame]);

  // Wallpaper auto-rotation
  useEffect(() => {
    if (appearance.rotationPaused || reducedMotion || customWallpaper) return;
    const t = window.setInterval(() => {
      if (document.hidden) return;
      setSelectedId((prev) => {
        const idx = SAMPLE_GAMES.findIndex((g) => g.id === prev);
        return SAMPLE_GAMES[(idx + 1) % SAMPLE_GAMES.length].id;
      });
    }, appearance.rotationIntervalSec * 1000);
    return () => window.clearInterval(t);
  }, [appearance.rotationPaused, appearance.rotationIntervalSec, reducedMotion, customWallpaper]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(t);
  }, [toast]);

  const cycleTheme = () =>
    setTheme((t) => THEME_ORDER[(THEME_ORDER.indexOf(t) + 1) % THEME_ORDER.length]);

  const showToast = (msg: string) => setToast(msg);

  const handleLaunch = (g: SampleGame) =>
    showToast(g.installed ? `Simulated launch: ${g.title} (${g.storefront}).` : `Simulated install queued: ${g.title}.`);

  const handleUploadWallpaper = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCustomWallpaper(reader.result);
        showToast(`Loaded custom local wallpaper: ${file.name}`);
      }
    };
    reader.readAsDataURL(file);
  };

  const rootFlags = [
    !appearance.glassEnabled ? 'lg-no-glass' : '',
    appearance.reducedTransparency ? 'lg-reduced-transparency' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={`relative h-screen w-screen overflow-hidden ${rootFlags}`}>
      <WallpaperStage
        game={selectedGame}
        customWallpaper={customWallpaper}
        allGames={SAMPLE_GAMES}
        theme={theme}
        brightness={appearance.bgBrightness}
        ambientIntensity={appearance.ambientIntensity}
        reducedMotion={reducedMotion}
      />

      {mode === 'desktop' ? (
        <DesktopShell
          page={page}
          onNavigate={setPage}
          theme={theme}
          onCycleTheme={cycleTheme}
          onSwitchConsole={() => setMode('console')}
          sidebarCollapsed={sidebarCollapsed}
          onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
          socialOpen={socialOpen}
          onToggleSocial={() => setSocialOpen((v) => !v)}
          search={search}
          onSearch={setSearch}
          unreadCount={SAMPLE_NOTIFICATIONS.filter((n) => n.unread).length}
          groupMessages={groupMessages}
          onSendGroup={(text) =>
            setGroupMessages((prev) => [...prev, { id: String(Date.now()), author: 'You', time: 'Now', text }])
          }
          onAction={showToast}
        >
          {page === 'home' && (
            <HomeView
              games={SAMPLE_GAMES}
              selectedGame={selectedGame}
              onSelect={(g) => setSelectedId(g.id)}
              onOpenDetails={(g) => {
                setSelectedId(g.id);
                setPage('game-details');
              }}
              onLaunch={handleLaunch}
              rotationPaused={appearance.rotationPaused}
              onTogglePause={() => setAppearance((a) => ({ ...a, rotationPaused: !a.rotationPaused }))}
              onStep={(delta) => {
                const idx = SAMPLE_GAMES.findIndex((g) => g.id === selectedId);
                setSelectedId(SAMPLE_GAMES[(idx + delta + SAMPLE_GAMES.length) % SAMPLE_GAMES.length].id);
              }}
            />
          )}
          {page === 'library' && (
            <LibraryView
              games={SAMPLE_GAMES}
              selected={selectedGame}
              search={search}
              onSelect={(g) => setSelectedId(g.id)}
              onOpenDetails={(g) => {
                setSelectedId(g.id);
                setPage('game-details');
              }}
            />
          )}
          {page === 'discover' && (
            <DiscoverView
              games={SAMPLE_GAMES}
              onOpenDetails={(g) => {
                setSelectedId(g.id);
                setPage('game-details');
              }}
            />
          )}
          {page === 'social' && <SocialView onAction={showToast} />}
          {page === 'platforms' && <PlatformsView />}
          {page === 'performance' && <PerformanceView />}
          {page === 'streaming' && <StreamingView onAction={showToast} />}
          {page === 'audio' && <AudioView />}
          {page === 'downloads' && <DownloadsView />}
          {page === 'compatibility' && <CompatibilityView games={SAMPLE_GAMES} />}
          {page === 'notifications' && <NotificationsView />}
          {page === 'login' && <LoginView onAction={showToast} />}
          {page === 'game-details' && (
            <GameDetailsView game={selectedGame} onBack={() => setPage('home')} onLaunch={handleLaunch} />
          )}
          {page === 'settings' && (
            <SettingsAppearanceView
              theme={theme}
              onSetTheme={setTheme}
              appearance={appearance}
              onUpdate={(patch) => setAppearance((prev) => ({ ...prev, ...patch }))}
              onReset={() => {
                setAppearance(DEFAULT_APPEARANCE);
                setCustomWallpaper(null);
                setTheme('wine');
              }}
              onUploadWallpaper={handleUploadWallpaper}
              hasCustomWallpaper={Boolean(customWallpaper)}
            />
          )}
        </DesktopShell>
      ) : (
        <ConsoleMode
          games={SAMPLE_GAMES}
          selectedGame={selectedGame}
          onSelect={(g) => setSelectedId(g.id)}
          onLaunch={handleLaunch}
          theme={theme}
          onCycleTheme={cycleTheme}
          onSwitchDesktop={() => setMode('desktop')}
        />
      )}

      {toast && (
        <div role="status" className="lg-glass lg-fade-in fixed bottom-5 right-5 z-50 px-4 py-2.5 text-xs font-medium">
          {toast}
        </div>
      )}
    </div>
  );
}
