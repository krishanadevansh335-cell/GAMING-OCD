import { useEffect } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useRoomStore } from '../../stores/useRoomStore';

// Runs in the main window throughout navigation. The HUD is a separate window.
export function HudVoiceBridge() {
  const connected = useRoomStore(s => s.connected);
  const muted = useRoomStore(s => s.muted);
  const deafened = useRoomStore(s => s.deafened);
  const people = useRoomStore(s => s.people);
  useEffect(() => {
    if (!isTauri()) return;
    void invoke('sync_hud_voice_state', { state: {
      connected, muted, deafened,
      participants: people.map(p => ({ id: p.id, name: p.name, speaking: null })),
      speaking_supported: false,
    } }).catch(() => {});
  }, [connected, muted, deafened, people]);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<string>('hud-voice-action', event => {
      const store = useRoomStore.getState();
      if (event.payload === 'toggle_mute') store.setMuted(!store.muted);
      if (event.payload === 'toggle_deafen') store.setDeafened(!store.deafened);
    }).then(stop => { if (disposed) stop(); else unlisten = stop; }).catch(() => {});
    return () => { disposed = true; unlisten?.(); };
  }, []);
  return null;
}
