import { useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { communicationService } from '../../services/communicationService';
import { activityForGame, numericId, readActivitySettings } from '../../services/socialActivity';
import { useCommunicationStore } from '../../stores/useCommunicationStore';
import { useGameStore } from '../../stores/useGameStore';

export function ActivitySync() {
  const [settings, setSettings] = useState(readActivitySettings);
  const session = useGameStore(s => s.activeSession);
  const games = useGameStore(s => s.games);
  const profile = useCommunicationStore(s => s.profile);
  const status = useCommunicationStore(s => s.status);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const discordId = useRef('');
  const published = useRef(false);
  useEffect(() => {
    const update = () => setSettings(readActivitySettings());
    window.addEventListener('onyx-activity-settings', update);
    return () => window.removeEventListener('onyx-activity-settings', update);
  }, []);
  const game = session?.status === 'running' ? games.find(g => g.id === session.game_id) : undefined;
  useEffect(() => {
    if (!isTauri()) return;
    const sync = () => {
      queue.current = queue.current.catch(() => {}).then(async () => {
        if (settings.share && game && profile && status === 'connected') {
          await communicationService.api('POST', '/v1/activity', activityForGame(game, settings));
          published.current = true;
        } else if (published.current) {
          await communicationService.api('DELETE', '/v1/activity').catch(() => {});
          published.current = false;
        }
      }).catch(() => {});
    };
    sync();
    const timer = window.setInterval(sync, 30000);
    return () => window.clearInterval(timer);
  }, [settings, game, profile, status]);
  useEffect(() => {
    if (!isTauri()) return;
    if (settings.discord && numericId(settings.discordId) && game) {
      discordId.current = settings.discordId;
      void invoke('discord_presence', { applicationId: settings.discordId, title: game.title }).catch(() => {});
    } else if (discordId.current) {
      const id = discordId.current;
      discordId.current = '';
      void invoke('discord_presence', { applicationId: id, title: null }).catch(() => {});
    }
  }, [settings.discord, settings.discordId, game]);
  return null;
}
