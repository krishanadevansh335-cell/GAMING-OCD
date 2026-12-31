import React, { useState } from 'react';
import { Download, HardDrive, RefreshCw, ShieldAlert, UserRound } from 'lucide-react';
import { useLocalProfileStore } from '../../stores/useLocalProfileStore';
import { useUpdaterStore } from '../../store/useUpdaterStore';
import { usePreferencesStore } from '../../store/usePreferencesStore';
import { isTauri } from '@tauri-apps/api/core';

export const SettingsPage: React.FC<{ onConnectAccount?: () => void }> = ({ onConnectAccount }) => {
  const username = useLocalProfileStore(state => state.username);
  const saveUsername = useLocalProfileStore(state => state.saveUsername);
  const [draft, setDraft] = useState(username);
  const [notice, setNotice] = useState('');
  const updateStatus = useUpdaterStore(s => s.status);
  const pendingUpdate = useUpdaterStore(s => s.pendingUpdate);
  const updateError = useUpdaterStore(s => s.error);
  const checkForUpdate = useUpdaterStore(s => s.checkForUpdate);
  const installUpdate = useUpdaterStore(s => s.installUpdate);
  const autoCheckUpdates = usePreferencesStore(s => s.autoCheckUpdates);
  const setAutoCheckUpdates = usePreferencesStore(s => s.setAutoCheckUpdates);

  return <div className="gcc-content-page gcc-settings-page">
    <header className="gcc-page-header">
      <h2 className="text-2xl font-bold tracking-tight text-white">Settings</h2>
      <p className="text-sm text-neutral-400">Local profile and connected services</p>
    </header>

    <section className="mb-5 max-w-3xl rounded-xl border border-neutral-800 bg-neutral-900/40 p-6">
      <div className="flex items-center gap-3">
        <UserRound className="h-6 w-6 text-emerald-400" />
        <h3 className="font-bold text-neutral-100">Local profile</h3>
        <span className="ml-auto rounded-full border border-emerald-800/60 bg-emerald-950/40 px-3 py-1 text-xs font-semibold text-emerald-300">This device</span>
      </div>
      <p className="mt-3 text-sm text-neutral-400">Choose a username for this installation. No email, password, or online account is needed.</p>
      <form className="mt-4 flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault();
        const error = saveUsername(draft);
        setNotice(error ?? 'Local username saved on this device.');
      }}>
        <input aria-label="Local username" autoComplete="nickname" minLength={3} maxLength={32} value={draft}
          onChange={event => setDraft(event.target.value)} placeholder="Your local username"
          className="min-w-[220px] flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-2 text-sm text-white" />
        <button className="rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950">Save local name</button>
      </form>
      {notice && <p role="status" className="mt-2 text-xs text-neutral-400">{notice}</p>}
    </section>

    <section className="mb-5 max-w-3xl rounded-xl border border-neutral-800 bg-neutral-900/40 p-6">
      <h3 className="font-bold text-neutral-100">Application updates</h3>
      <p className="mt-2 text-sm text-neutral-400">GCC checks for signed updates and asks before installing one.</p>
      <label className="mt-4 flex items-center justify-between gap-4 text-sm text-neutral-300">
        Check automatically at startup
        <input type="checkbox" checked={autoCheckUpdates} onChange={event => setAutoCheckUpdates(event.target.checked)} />
      </label>
      <div className="mt-4 flex flex-wrap gap-2">
        <button disabled={!isTauri() || updateStatus === 'checking'} onClick={() => void checkForUpdate()}
          className="inline-flex items-center gap-2 rounded-lg border border-neutral-700 px-4 py-2 text-sm text-neutral-200 disabled:opacity-50">
          <RefreshCw size={15} /> {updateStatus === 'checking' ? 'Checking…' : 'Check for updates'}
        </button>
        {pendingUpdate && <button onClick={() => void installUpdate()} className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-neutral-950">
          <Download size={15} /> Install {pendingUpdate.version}
        </button>}
      </div>
      {updateStatus === 'up-to-date' && <p role="status" className="mt-3 text-sm text-emerald-300">GCC is up to date.</p>}
      {updateError && <p role="alert" className="mt-3 text-sm text-amber-300">{updateError}</p>}
      {!isTauri() && <p className="mt-3 text-xs text-neutral-500">Update checks are available in the installed desktop app.</p>}
    </section>

    <section className="mb-5 max-w-3xl rounded-xl border border-neutral-800 bg-neutral-900/40 p-6">
      <h3 className="font-bold text-neutral-100">Online communication account</h3>
      <p className="mt-3 text-sm text-neutral-400">Optional. Use your email and password for your online GCC profile and communication. Your local game library stays on this device. GCC does not need your Steam or Epic password to open those clients.</p>
      {onConnectAccount && <button onClick={onConnectAccount} className="mt-4 rounded-lg border border-emerald-700 px-4 py-2 text-sm font-semibold text-emerald-300">Sign in or create online account</button>}
    </section>

    <section className="max-w-3xl rounded-xl border border-neutral-800 bg-neutral-900/40 p-6">
      <div className="flex items-center gap-3">
        <HardDrive className="h-6 w-6 text-neutral-400" />
        <h3 className="font-bold text-neutral-100">Operating system handoff</h3>
        <span className="ml-auto rounded-full border border-amber-800/60 bg-amber-950/40 px-3 py-1 text-xs font-semibold text-amber-300">Unavailable</span>
      </div>
      <p className="mt-4 flex items-start gap-2 text-sm text-neutral-400">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        GCC has no verified, non-destructive boot manager integration on this system. OS handoff controls will be available after that integration is implemented and validated.
      </p>
    </section>
  </div>;
};
