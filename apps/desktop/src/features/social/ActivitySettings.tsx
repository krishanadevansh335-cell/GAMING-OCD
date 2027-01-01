import { useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { numericId, readActivitySettings, saveActivitySettings } from '../../services/socialActivity';

export function ActivitySettings() {
  const [settings, setSettings] = useState(readActivitySettings);
  const [notice, setNotice] = useState('');
  const update = (patch: Partial<typeof settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveActivitySettings(next);
  };
  async function testDiscord() {
    if (!numericId(settings.discordId)) { setNotice('Enter a valid Discord application ID.'); return; }
    try {
      await invoke('discord_presence', { applicationId: settings.discordId, title: 'ONYX Launcher' });
      await invoke('discord_presence', { applicationId: settings.discordId, title: null });
      setNotice('Discord RPC connection verified.');
    } catch (error) { setNotice(String(error)); }
  }
  return <section className="gcc-card space-y-4 lg:col-span-2">
    <h3 className="text-lg font-semibold">Game activity & presence</h3>
    <label className="flex items-center gap-3"><input type="checkbox" checked={settings.share} onChange={e => update({ share: e.target.checked })}/> Share running games with ONYX friends</label>
    <p className="text-sm text-neutral-400">Activity is visible to accepted friends who are not blocked. Steam lobby sharing requires a lobby ID.</p>
    <div className="grid gap-3 md:grid-cols-2">
      <label>Steam app ID<input className="gcc-control" value={settings.steamAppId} onChange={e => update({ steamAppId: e.target.value.trim() })} placeholder="e.g. 440"/></label>
      <label>Steam lobby ID<input className="gcc-control" value={settings.steamLobbyId} onChange={e => update({ steamLobbyId: e.target.value.trim() })} placeholder="Optional lobby ID"/></label>
    </div>
    <p className="text-xs text-neutral-400">Enter the current game's lobby ID to share a join link. Clear it when the lobby ends.</p>
    <label className="flex items-center gap-3"><input type="checkbox" checked={settings.discord} onChange={e => update({ discord: e.target.checked })}/> Enable Discord Rich Presence</label>
    <label className="block">Discord application ID<input className="gcc-control" value={settings.discordId} onChange={e => update({ discordId: e.target.value.trim() })} placeholder="Application ID from Discord Developer Portal"/></label>
    <button className="gcc-button" onClick={() => void testDiscord()}>Test Discord connection</button>
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </section>;
}
