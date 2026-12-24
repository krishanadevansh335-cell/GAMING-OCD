import React, { useState } from 'react';
import { Globe, HardDrive, ShieldAlert, UserRound } from 'lucide-react';
import { useLocalProfileStore } from '../../stores/useLocalProfileStore';
import { useAppearanceStore, type ColorTheme } from '../../stores/useAppearanceStore';

export const SettingsPage: React.FC<{ onConnectAccount?: () => void }> = ({ onConnectAccount }) => {
  const username = useLocalProfileStore(state => state.username);
  const saveUsername = useLocalProfileStore(state => state.saveUsername);
  const { theme, typography, setTheme, setAdaptive } = useAppearanceStore();
  const [draft, setDraft] = useState(username);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);

  return (
    <div className="gcc-content-page gcc-settings-page">
      <header className="gcc-page-header">
        <h2>Settings</h2>
        <p>Manage your local profile, optional online communication account, and platform status.</p>
      </header>

      <div className="grid max-w-5xl gap-5 lg:grid-cols-2">
        <section className="gcc-card space-y-4 lg:col-span-2">
          <h3 className="text-base font-bold text-neutral-100">Appearance</h3>
          <label className="block space-y-1 text-sm text-neutral-300">
            Color theme
            <select className="gcc-control" value={theme} onChange={event => setTheme(event.target.value as ColorTheme)}>
              <option value="emerald-black">Emerald Black</option>
              <option value="wine-red-beige">Wine Red Beige</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm text-neutral-300">
            <input type="checkbox" checked={typography.enabled} onChange={event => setAdaptive(event.target.checked)} />
            Adaptive game title typography
          </label>
          <p className="text-xs text-neutral-400">Game titles use the selected display font. Navigation, chat and settings retain the standard font.</p>
        </section>
        <section className="gcc-card flex flex-col gap-4 lg:col-span-2">
          <div className="flex flex-wrap items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-emerald-800/50 bg-emerald-950/40 text-emerald-400">
              <UserRound className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-bold text-neutral-100">Local profile</h3>
              <p className="text-xs text-neutral-400">Saved on this device only. No email, password, or online account required.</p>
            </div>
            <span className="gcc-pill gcc-pill-emerald">This device</span>
          </div>
          <form
            className="flex flex-wrap items-center gap-2.5"
            onSubmit={event => {
              event.preventDefault();
              const error = saveUsername(draft);
              setNotice(error ? { text: error, error: true } : { text: 'Local username saved on this device.', error: false });
            }}
          >
            <input
              aria-label="Local username"
              autoComplete="nickname"
              minLength={3}
              maxLength={32}
              value={draft}
              onChange={event => setDraft(event.target.value)}
              placeholder="Choose a local username (3–32 characters)"
              className="gcc-control min-w-[220px] flex-1"
            />
            <button className="gcc-btn gcc-btn-primary">Save local name</button>
          </form>
          {notice && (
            <p role="status" className={`gcc-alert ${notice.error ? 'gcc-alert-err' : 'gcc-alert-ok'}`}>
              {notice.text}
            </p>
          )}
        </section>

        <section className="gcc-card flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl border border-neutral-800 bg-neutral-950 text-emerald-400">
                <Globe className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-neutral-100">Online communication</h3>
                <p className="text-xs text-neutral-400">Optional cloud sync &amp; social</p>
              </div>
              <span className="gcc-pill gcc-pill-slate">Optional</span>
            </div>
            <p className="text-sm leading-relaxed text-neutral-400">
              Use an email and password only if you want online GCC communities, messaging, and friend presence. Your local game library stays offline on this device. GCC never asks for your Steam or Epic password.
            </p>
          </div>
          <div>
            {onConnectAccount ? (
              <button onClick={onConnectAccount} className="gcc-btn gcc-btn-primary">
                Sign in or create account
              </button>
            ) : (
              <span className="gcc-pill gcc-pill-emerald">Desktop app online sync available</span>
            )}
          </div>
        </section>

        <section className="gcc-card flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl border border-amber-800/40 bg-amber-950/25 text-amber-300">
                <HardDrive className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-bold text-neutral-100">Operating system handoff</h3>
                <p className="text-xs text-neutral-400">Windows ↔ Bazzite boot routing</p>
              </div>
              <span className="gcc-pill gcc-pill-amber">Unavailable</span>
            </div>
            <div className="gcc-alert gcc-alert-warn">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                GCC has no verified, non-destructive boot manager integration on this system. OS handoff controls remain locked until validated safely.
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
