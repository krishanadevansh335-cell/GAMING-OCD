import React, { useEffect } from 'react';
import { Shell } from '../components/layout/Shell';
import { useGameStore } from '../stores/useGameStore';
import { HomePage } from '../pages/Home/HomePage';
import { LibraryPage } from '../pages/Library/LibraryPage';
import { CompatibilityPage } from '../pages/Compatibility/CompatibilityPage';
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

export const App: React.FC = () => {
  const { activeTab, loadGames } = useGameStore();
  const account = useCommunicationStore(s => s.profile);
  const accountLoading = useCommunicationStore(s => s.loading);
  const restoreAccount = useCommunicationStore(s => s.restore);
  const setCommunicationStatus = useCommunicationStore(s => s.setStatus);

  useEffect(() => {
    loadGames();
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
      case 'library':
        return <LibraryPage />;
      case 'compatibility':
        return <CompatibilityPage />;
      case 'performance':
        return <PerformancePage />;
      case 'audio':
        return <AudioPage />;
      case 'streaming':
        return <StreamingPage />;
      case 'settings':
        return <SettingsPage />;
      default:
        return <LibraryPage />;
    }
  };

  if (isTauri() && accountLoading && !account) return <div className="gcc-account-gate"><p>Restoring secure session…</p></div>;
  if (isTauri() && !account) return <AccountGate />;
  return <Shell>{renderActiveTab()}</Shell>;
};
export default App;
