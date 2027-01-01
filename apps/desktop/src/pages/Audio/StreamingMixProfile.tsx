import { useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { matchMix, snapshotMix, type MixerChannel, type MixSnapshot } from '../../services/audioMixerModel';
import { normalizeProcessing, readProcessing, saveProcessing } from '../../services/audioProcessing';

const key = 'onyx.streaming.mix.v1';
function readProfile() {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!data || !Array.isArray(data.channels)) return null;
    const channels: MixSnapshot[] = data.channels.filter((c: MixSnapshot) => c &&
      typeof c.name === 'string' && typeof c.master === 'boolean' && typeof c.muted === 'boolean' &&
      Number.isFinite(c.volume) && c.volume >= 0 && c.volume <= 1);
    return { channels, processing: normalizeProcessing(data.processing ?? {}) };
  } catch { return null; }
}

export function StreamingMixProfile({ channels, refresh, notify }: {
  channels: MixerChannel[]; refresh: () => void; notify: (message: string) => void;
}) {
  const [profile, setProfile] = useState(readProfile);
  const [busy, setBusy] = useState(false);
  function save() {
    try {
      const next = { channels: snapshotMix(channels), processing: readProcessing() };
      localStorage.setItem(key, JSON.stringify(next)); setProfile(next);
      notify('Streaming mix profile saved on this device.');
    } catch { notify('Could not save the streaming profile.'); }
  }
  async function apply() {
    if (!profile || !isTauri()) return;
    setBusy(true);
    try {
      const matches = matchMix(profile.channels, channels);
      const results = await Promise.allSettled(matches.map(c => invoke('mixer_set', c)));
      saveProcessing(profile.processing);
      const failed = results.filter(r => r.status === 'rejected').length;
      notify(`Streaming profile applied to ${matches.length - failed} sessions. ${profile.channels.length - matches.length} unavailable, ${failed} failed.`);
    } catch (error) { notify('Could not fully apply streaming profile: ' + String(error)); }
    finally { setBusy(false); refresh(); }
  }
  return <section className="onyx-mixer-snapshot">
    <div><h3 className="onyx-mixer-label">Streaming mix profile</h3>
      <p>Save system session levels and ONYX microphone processing together. Applying changes the matching Windows sessions.</p></div>
    <div className="flex flex-wrap gap-2">
      <button className="gcc-btn" disabled={!channels.length || busy} onClick={save}>Save profile</button>
      <button className="gcc-btn" disabled={!profile || !channels.length || busy} onClick={() => void apply()}>Apply profile</button>
    </div>
  </section>;
}
