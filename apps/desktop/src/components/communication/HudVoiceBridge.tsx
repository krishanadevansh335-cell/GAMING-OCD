import { useEffect } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useRoomStore } from '../../stores/useRoomStore';
import { useVoiceControllerContext } from '../../features/voice/VoiceProvider';

// Runs in the main window throughout navigation. The HUD is a separate window.
export function HudVoiceBridge() {
  const { voice } = useVoiceControllerContext();
  const connected = useRoomStore(s => s.connected);
  const muted = useRoomStore(s => s.muted);
  const deafened = useRoomStore(s => s.deafened);
  const people = useRoomStore(s => s.people);
  useEffect(() => {
    if (!isTauri()) return;
    const live = voice.status === 'connected' || voice.status === 'reconnecting';
    void invoke('sync_hud_voice_state', { state: {
      connected: live || connected, muted: live ? voice.muted : muted, deafened: live ? voice.deafened : deafened,
      participants: live
        ? voice.members.map(p => ({ id: p.identity, name: p.name, speaking: p.speaking }))
        : people.map(p => ({ id: p.id, name: p.name, speaking: null })),
      speaking_supported: live,
    } }).catch(() => {});
  }, [connected, muted, deafened, people, voice.status, voice.muted, voice.deafened, voice.members]);
  useEffect(() => {
    if (!isTauri()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<string>('hud-voice-action', event => {
      if (voice.status === 'connected' || voice.status === 'reconnecting') {
        if (event.payload === 'toggle_mute') void voice.toggleMute();
        if (event.payload === 'toggle_deafen') voice.toggleDeafen();
        return;
      }
      const store = useRoomStore.getState();
      if (event.payload === 'toggle_mute') store.setMuted(!store.muted);
      if (event.payload === 'toggle_deafen') store.setDeafened(!store.deafened);
    }).then(stop => { if (disposed) stop(); else unlisten = stop; }).catch(() => {});
    return () => { disposed = true; unlisten?.(); };
  }, [voice.status, voice.toggleMute, voice.toggleDeafen]);
  return null;
}
