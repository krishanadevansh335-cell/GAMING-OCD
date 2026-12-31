import { VoiceProvider } from '../features/voice/VoiceProvider';
import React, { useEffect, useState } from 'react';
import { Shell } from '../components/layout/Shell';
import { useGameStore } from '../stores/useGameStore';
import { HomePage } from '../pages/Home/HomePage';
import { LibraryPage } from '../pages/Library/LibraryPage';
import { PerformancePage } from '../pages/Performance/PerformancePage';
import { AudioPage } from '../pages/Audio/AudioPage';
import { StreamingPage } from '../pages/Streaming/StreamingPage';
import { SettingsPage } from '../pages/Settings/SettingsPage';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { LaunchOutcome } from '../types/game';
import { AccountGate } from '../components/communication/AccountGate';
import { communicationService } from '../services/communicationService';
import { useCommunicationStore } from '../stores/useCommunicationStore';
import { CommunicationPage } from '../pages/Communication/CommunicationPage';
import { GameCenterPage } from '../pages/GameCenter/GameCenterPage';
import { HudVoiceBridge } from '../components/communication/HudVoiceBridge';
import { finishSessionPreset } from '../services/sessionPreset';
import { prefetchGameCovers } from '../services/artwork';
import { ensureAutomaticMetadata } from '../services/metadataRefresh';
import { useAppearanceStore } from '../stores/useAppearanceStore';
import { ConsolePage } from '../pages/Console/ConsolePage';
import { useConsoleMode } from '../pages/Console/useConsoleMode';
import { DialogProvider } from '../components/dialogs/DialogProvider';
import { MusicPlayback } from '../components/music/MusicPlayback';
import { UpdatePrompt } from '../components/common/UpdatePrompt';
import { useUpdaterStore } from '../store/useUpdaterStore';
import { usePreferencesStore } from '../store/usePreferencesStore';

const AppContent: React.FC = () => {
  const consoleMode = useConsoleMode();
  const autoCheckUpdates = usePreferencesStore(s => s.autoCheckUpdates);
  const checkForUpdate = useUpdaterStore(s => s.checkForUpdate);
  useEffect(() => { if (autoCheckUpdates) void checkForUpdate(); }, [autoCheckUpdates, checkForUpdate]);
  const [accountGateOpen, setAccountGateOpen] = useState(false);
  const [backupNotice, setBackupNotice] = useState('');
  const { activeTab, loadGames } = useGameStore();
  const games = useGameStore(s => s.games);
  const colorTheme = useAppearanceStore(s => s.theme);

  useEffect(() => { document.documentElement.dataset.gccTheme = colorTheme; }, [colorTheme]);
  const account = useCommunicationStore(s => s.profile);
  const restoreAccount = useCommunicationStore(s => s.restore);
  const setCommunicationStatus = useCommunicationStore(s => s.setStatus);

  useEffect(() => {
    loadGames();
  }, [loadGames]);

  useEffect(() => { prefetchGameCovers(games); }, [games]);

  const hasGames = games.length > 0;
  useEffect(() => {
    if (!isTauri() || !hasGames) return;
    void ensureAutomaticMetadata().then(() => loadGames()).catch(() => {});
  }, [hasGames, loadGames]);

  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    const subscription = listen('library-metadata-updated', () => { void loadGames(); });
    return () => { disposed = true; void subscription.then(stop => { if (disposed) stop(); }).catch(() => {}); };
  }, [loadGames]);

  useEffect(() => {
    if (!isTauri()) return;
    void restoreAccount();
    let stop: (() => void) | undefined;
    let disposed = false;
    void communicationService.onStatus(setCommunicationStatus).then(unlisten => {
      if (disposed) unlisten(); else stop = unlisten;
    });
    return () => { disposed = true; stop?.(); };
  }, [restoreAccount, setCommunicationStatus]);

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
      if (event.payload.status === 'exited' || event.payload.status === 'failed') {
        void finishSessionPreset(event.payload.game_id);
      }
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
      case 'profiles':
        return <GameCenterPage />;
      case 'library':
      case 'compatibility':
        return <LibraryPage />;
      case 'performance':
        return <PerformancePage />;
      case 'audio':
        return <AudioPage onConnectAccount={isTauri() && !account ? () => setAccountGateOpen(true) : undefined} />;
      case 'streaming':
        return <StreamingPage />;
      case 'settings':
        return <SettingsPage onConnectAccount={isTauri() && !account ? () => setAccountGateOpen(true) : undefined} />;
      case 'communication':
        return <CommunicationPage onConnectAccount={isTauri() && !account ? () => setAccountGateOpen(true) : undefined} />;
      default:
        return <LibraryPage />;
    }
  };

  return <>
    <UpdatePrompt />
    <MusicPlayback />
    <HudVoiceBridge />
    {consoleMode.open ? <ConsolePage onExit={consoleMode.exit} notice={consoleMode.notice} /> : <Shell onEnterConsole={consoleMode.enter} onConnectAccount={isTauri() && !account ? () => setAccountGateOpen(true) : undefined}>
      {consoleMode.notice && <p role="status" className="gcc-alert">{consoleMode.notice}</p>}
      {backupNotice && <div role="status" className="mb-3 rounded-lg border border-neutral-700 bg-neutral-900 p-3 text-sm text-neutral-200">
        {backupNotice} <button className="ml-2 underline" onClick={() => setBackupNotice('')}>Dismiss</button>
      </div>}
      {renderActiveTab()}
    </Shell>}
    {accountGateOpen && <AccountGate onClose={() => setAccountGateOpen(false)} />}
  </>;
};
export const App: React.FC = () => <DialogProvider><VoiceProvider><AppContent /></VoiceProvider></DialogProvider>;
export default App;
