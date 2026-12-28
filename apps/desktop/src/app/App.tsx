import React, { useEffect, useState } from 'react';
import { Shell } from '../components/layout/Shell';
import { useGameStore } from '../stores/useGameStore';
import { HomePage } from '../pages/Home/HomePage';
import { LibraryPage } from '../pages/Library/LibraryPage';
import { CompatibilityPage } from '../pages/Compatibility/CompatibilityPage';
import { PerformancePage } from '../pages/Performance/PerformancePage';
import { AudioPage } from '../pages/Audio/AudioPage';
import { useVoiceRoom } from '../features/voice/useVoiceRoom';
import { StreamingPage } from '../pages/Streaming/StreamingPage';
import { SettingsPage } from '../pages/Settings/SettingsPage';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { LaunchOutcome } from '../types/game';
import { AccountGate } from '../components/communication/AccountGate';
import { communicationService } from '../services/communicationService';
import { useCommunicationStore } from '../stores/useCommunicationStore';
import { UpdatePrompt } from '../components/common/UpdatePrompt';
import { useUpdaterStore } from '../store/useUpdaterStore';
import { usePreferencesStore } from '../store/usePreferencesStore';
import { onlineVoice } from '../services/onlineVoice';
import { DiscoverPage } from '../pages/Discover';
import { SocialPage } from '../pages/Social';
import { DownloadsPage } from '../pages/Downloads';
import { AudioStudioPage } from '../pages/AudioStudio';
import { CapturePage } from '../pages/Capture';
import { CommunicationPage } from '../pages/Communication/CommunicationPage';

export const App: React.FC = () => {
  const [accountGateOpen, setAccountGateOpen] = useState(false);
  const { activeTab, loadGames } = useGameStore();
  const voice = useVoiceRoom();
  const [voiceRoomName, setVoiceRoomName] = useState('voice-duo');
  const account = useCommunicationStore(s => s.profile);
  const restoreAccount = useCommunicationStore(s => s.restore);
  const setCommunicationStatus = useCommunicationStore(s => s.setStatus);
  const autoCheckUpdates = usePreferencesStore(s => s.autoCheckUpdates);
  const checkForUpdate = useUpdaterStore(s => s.checkForUpdate);

  useEffect(() => {
    if (onlineVoice && !account && voice.status !== 'disconnected') void voice.leave();
  }, [account, voice.status, voice.leave]);

  useEffect(() => {
    loadGames();
  }, [loadGames]);

  useEffect(() => {
    if (autoCheckUpdates) void checkForUpdate();
  }, [autoCheckUpdates, checkForUpdate]);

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
        return <HomePage onConnectAccount={isTauri() && !account ? () => setAccountGateOpen(true) : undefined} />;
      case 'library':
        return <LibraryPage />;
      case 'discover':
        return <DiscoverPage />;
      case 'social':
        return <SocialPage />;
      case 'compatibility':
        return <CompatibilityPage />;
      case 'capture':
        return <><CapturePage /><StreamingPage voice={voice} roomName={voiceRoomName} setRoomName={setVoiceRoomName} /></>;
      case 'downloads':
        return <DownloadsPage />;
      case 'performance':
        return <PerformancePage />;
      case 'audio':
        return <><AudioStudioPage /><AudioPage voice={voice} roomName={voiceRoomName} setRoomName={setVoiceRoomName} /></>;
      case 'streaming':
        return <StreamingPage voice={voice} roomName={voiceRoomName} setRoomName={setVoiceRoomName} />;
      case 'settings':
        return <SettingsPage onConnectAccount={isTauri() && !account ? () => setAccountGateOpen(true) : undefined} />;
      case 'communication':
        return <CommunicationPage onConnectAccount={isTauri() && !account ? () => setAccountGateOpen(true) : undefined} />;
      default:
        return <LibraryPage />;
    }
  };

  return <>
    <Shell onConnectAccount={isTauri() && !account ? () => setAccountGateOpen(true) : undefined}>
      {renderActiveTab()}
    </Shell>
    {accountGateOpen && <AccountGate onClose={() => setAccountGateOpen(false)} />}
    <UpdatePrompt />
  </>;
};
export default App;
