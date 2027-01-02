import { VoiceProvider } from '../features/voice/VoiceProvider';
import { ActivitySync } from '../features/social/ActivitySync';
import React, { useEffect, useRef, useState } from 'react';
import { Shell } from '../components/layout/Shell';
import { useGameStore } from '../stores/useGameStore';
import { HomePage } from '../pages/Home/HomePage';
import { LibraryPage } from '../pages/Library/LibraryPage';
import { PerformancePage } from '../pages/Performance/PerformancePage';
import { AudioPage } from '../pages/Audio/AudioPage';
import { StreamingPage } from '../pages/Streaming/StreamingPage';
import { DeckPage } from '../pages/Deck/DeckPage';
import { ReplayPage } from '../pages/Replay/ReplayPage';
import { HardwarePage } from '../pages/Hardware/HardwarePage';
import { useReplayStore } from '../stores/useReplayStore';
import { SettingsPage } from '../pages/Settings/SettingsPage';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { LaunchOutcome } from '../types/game';
import { AccountGate, UsernameSetup } from '../components/communication/AccountGate';
import { communicationService } from '../services/communicationService';
import { useCommunicationStore } from '../stores/useCommunicationStore';
import { CommunicationPage } from '../pages/Communication/CommunicationPage';
import { GameProfilesPage } from '../pages/Profiles/GameProfilesPage';
import { GamingSessionPage } from '../pages/Session/GamingSessionPage';
import { prefetchGameCovers } from '../services/artwork';
import { ensureAutomaticMetadata } from '../services/metadataRefresh';
import { useAppearanceStore } from '../stores/useAppearanceStore';
import { ConsolePage } from '../pages/Console/ConsolePage';
import { useConsoleMode } from '../pages/Console/useConsoleMode';
import { DialogProvider } from '../components/dialogs/DialogProvider';
import { MusicPlayback } from '../components/music/MusicPlayback';
import { GameMusicAutomation } from '../components/music/GameMusicAutomation';
import { MusicRuntime } from '../components/music/MusicRuntime';
import { SystemMediaControls } from '../components/music/SystemMediaControls';
import { UpdatePrompt } from '../components/common/UpdatePrompt';
import { useUpdaterStore } from '../store/useUpdaterStore';
import { usePreferencesStore } from '../store/usePreferencesStore';

const AuthenticatedAppContent: React.FC = () => {
  const consoleMode = useConsoleMode();
  useEffect(() => () => { useReplayStore.getState().stop(); }, []);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void listen('onyx-replay-save', () => {
      if (useReplayStore.getState().active) void useReplayStore.getState().save(30);
    }).then(fn => { if (disposed) fn(); else stop = fn; }).catch(() => {});
    return () => { disposed = true; stop?.(); };
  }, []);
  const autoCheckUpdates = usePreferencesStore(s => s.autoCheckUpdates);
  const checkForUpdate = useUpdaterStore(s => s.checkForUpdate);
  const recoverInterruptedUpdate = useUpdaterStore(s => s.recoverInterruptedUpdate);
  const updateRecovery = useRef<Promise<void> | null>(null);
  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    const check = () => void checkForUpdate(true);
    updateRecovery.current ??= recoverInterruptedUpdate();
    void updateRecovery.current.then(() => { if (active && autoCheckUpdates) check(); });
    if (!autoCheckUpdates) return () => { active = false; };
    const timer = window.setInterval(check, 60 * 60 * 1000);
    window.addEventListener('focus', check);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', check); };
  }, [autoCheckUpdates, checkForUpdate, recoverInterruptedUpdate]);
  const [backupNotice, setBackupNotice] = useState('');
  const { activeTab, loadGames } = useGameStore();
  const games = useGameStore(s => s.games);
  const colorTheme = useAppearanceStore(s => s.theme);

  useEffect(() => { document.documentElement.dataset.gccTheme = colorTheme; }, [colorTheme]);
  const setCommunicationStatus = useCommunicationStore(s => s.setStatus);

  useEffect(() => {
    loadGames();
  }, [loadGames]);

  useEffect(() => { prefetchGameCovers(games); }, [games]);

  const hasGames = games.length > 0;
  useEffect(() => {
    if (!isTauri() || !hasGames) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout>;
    const scheduleRetry = () => {
      if (!cancelled) retry = setTimeout(run, 5 * 60 * 1000);
    };
    function run() {
      void ensureAutomaticMetadata().then(result => {
        if (cancelled) return;
        if (result.updated || result.artwork_updated) void loadGames();
        if (result.error) scheduleRetry();
      }).catch(scheduleRetry);
    }
    run();
    return () => { cancelled = true; clearTimeout(retry); };
  }, [hasGames, loadGames]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const subscription = listen('library-metadata-updated', () => { void loadGames(); });
    return () => { disposed = true; void subscription.then(stop => { if (disposed) stop(); }).catch(() => {}); };
  }, [loadGames]);

  useEffect(() => {
    if (!isTauri()) return;
    let stop: (() => void) | undefined;
    let disposed = false;
    void communicationService.onStatus(setCommunicationStatus).then(unlisten => {
      if (disposed) unlisten(); else stop = unlisten;
    });
    void communicationService.connectionStatus().then(setCommunicationStatus).catch(() => {});
    return () => { disposed = true; stop?.(); };
  }, [setCommunicationStatus]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void listen<{ ok: boolean; error?: string }>('save-auto-backup-result', event => {
      setBackupNotice(event.payload.ok ? 'Automatic save backup completed.' : `Automatic save backup failed: ${event.payload.error ?? 'Unknown error'}`);
    }).then(fn => { if (disposed) fn(); else stop = fn; }).catch(() => {});
    return () => { disposed = true; stop?.(); };
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void listen<LaunchOutcome>('game-launch-lifecycle', event => {
      const store = useGameStore.getState();
      store.updateLaunchLifecycle(event.payload);
      if (event.payload.status === 'exited') void store.loadSessions();
    }).then(dispose => {
      if (disposed) dispose();
      else unlisten = dispose;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const renderActiveTab = () => {
    switch (activeTab) {
      case 'home':
        return <HomePage />;
      case 'session':
        return <GamingSessionPage />;
      case 'profiles':
        return <GameProfilesPage />;
      case 'library':
      case 'compatibility':
        return <LibraryPage />;
      case 'performance':
        return <PerformancePage />;
      case 'audio':
        return <AudioPage />;
      case 'streaming':
        return <StreamingPage />;
      case 'deck':
        return <DeckPage />;
      case 'replay':
        return <ReplayPage />;
      case 'display':
      case 'devices':
      case 'lighting':
      case 'hardware':
        return <HardwarePage key={activeTab} initialSection={activeTab === 'display' || activeTab === 'lighting' ? activeTab : 'devices'} />;
      case 'settings':
        return <SettingsPage />;
      case 'communication':
        return <CommunicationPage />;
      default:
        return <LibraryPage />;
    }
  };

  return <>
    <ActivitySync />
    <UpdatePrompt />
    <MusicPlayback />
    <MusicRuntime />
    <SystemMediaControls />
    <GameMusicAutomation />
    {consoleMode.open ? <ConsolePage onExit={consoleMode.exit} notice={consoleMode.notice} /> : <Shell onEnterConsole={consoleMode.enter}>
      {consoleMode.notice && <p role="status" className="gcc-alert">{consoleMode.notice}</p>}
      {backupNotice && <div role="status" className="mb-3 rounded-lg border border-neutral-700 bg-neutral-900 p-3 text-sm text-neutral-200">
        {backupNotice} <button className="ml-2 underline" onClick={() => setBackupNotice('')}>Dismiss</button>
      </div>}
      {renderActiveTab()}
    </Shell>}
  </>;
};
const AppContent: React.FC = () => {
  const profile = useCommunicationStore(s => s.profile);
  const connectionStatus = useCommunicationStore(s => s.status);
  const sessionChecked = useCommunicationStore(s => s.sessionChecked);
  const restoreAccount = useCommunicationStore(s => s.restore);

  useEffect(() => {
    if (isTauri()) void restoreAccount();
  }, [restoreAccount]);

  if (!isTauri()) return <AccountGate required desktopOnly />;
  if (isTauri() && !sessionChecked) {
    return <main className="gcc-account-gate gcc-account-overlay" role="status" aria-live="polite">
      <div className="gcc-account-card"><div className="gcc-brand-mark">O</div><p className="gcc-eyebrow">ONYX LUNCHER ACCOUNT</p><h1>Checking your account…</h1><p className="gcc-muted">Restoring your saved sign-in.</p></div>
    </main>;
  }
  if (isTauri() && (!profile || connectionStatus === 'unauthorized')) return <AccountGate required />;
  if (profile?.needs_username) return <UsernameSetup />;
  return <AuthenticatedAppContent />;
};
export const App: React.FC = () => <DialogProvider><VoiceProvider><AppContent /></VoiceProvider></DialogProvider>;
export default App;
