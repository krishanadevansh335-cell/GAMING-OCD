import { ActivitySettings } from '../../features/social/ActivitySettings';
import React, { useState } from 'react';
import { Globe, HardDrive, ShieldAlert, UserRound } from 'lucide-react';
import { useLocalProfileStore } from '../../stores/useLocalProfileStore';
import { useAppearanceStore, type ColorTheme } from '../../stores/useAppearanceStore';
import { useGameStore } from '../../stores/useGameStore';
import { displayFonts, displayFontForGame, type DisplayFont } from '../../services/adaptiveTypography';
import { Card, CardHeader, CardTitle, CardDescription } from '../../components/ui/card';
import { Badge } from '../../components/ui/badge';
import { Button } from '../../components/ui/button';
import { PlatformHandoff } from './PlatformHandoff';

export const SettingsPage: React.FC<{ onConnectAccount?: () => void }> = ({ onConnectAccount }) => {
  const username = useLocalProfileStore(state => state.username);
  const saveUsername = useLocalProfileStore(state => state.saveUsername);
  const { theme, typography, setTheme, setAdaptive, setGameFont } = useAppearanceStore();
  const games = useGameStore(s => s.games);
  const [fontGameId, setFontGameId] = useState('');
  const fontGame = games.find(game => game.id === fontGameId) ?? games[0];
  const [draft, setDraft] = useState(username);
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);

  return (
    <div className="gcc-content-page gcc-settings-page">
      <header className="gcc-page-header">
        <h2>Settings</h2>
        <p>Manage your local profile, optional online communication account, and platform status.</p>
      </header>

      <div className="grid max-w-6xl gap-5 lg:grid-cols-2">
        <ActivitySettings />
        <Card className="gcc-card space-y-4 lg:col-span-2">
          <CardHeader><CardTitle>Appearance</CardTitle><CardDescription>Theme and game title styling for this device.</CardDescription></CardHeader>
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
          <div className="space-y-3 border-t border-white/15 pt-4">
            <h4 className="text-sm font-semibold text-neutral-100">Game title appearance</h4>
            {fontGame ? <>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-sm text-neutral-300">Game
                  <select className="gcc-control" value={fontGame.id} onChange={event => setFontGameId(event.target.value)}>
                    {games.map(game => <option key={game.id} value={game.id}>{game.title}</option>)}
                  </select>
                </label>
                <label className="block space-y-1 text-sm text-neutral-300">Title font
                  <select className="gcc-control" disabled={!typography.enabled} value={typography.overrides[fontGame.id] ?? 'auto'} onChange={event => setGameFont(fontGame.id, event.target.value as DisplayFont)}>
                    {displayFonts.map(font => <option key={font.id} value={font.id}>{font.label}</option>)}
                  </select>
                </label>
              </div>
              <p className="text-xl font-bold text-neutral-100" style={{ fontFamily: displayFontForGame(fontGame, typography) }}>{fontGame.title}</p>
              <p className="text-xs text-neutral-400">Preview · Changes are saved automatically on this device.</p>
            </> : <p className="text-xs text-neutral-400">Add a game in Game Launcher to customize its title font.</p>}
          </div>
        </Card>
        <PlatformHandoff />
        <Card className="gcc-card flex flex-col gap-4 lg:col-span-2">
          <div className="flex flex-wrap items-center gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-xl border border-emerald-800/50 bg-emerald-950/40 text-emerald-400">
              <UserRound className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-bold text-neutral-100">Local profile</h3>
              <p className="text-xs text-neutral-400">Saved on this device only. No email, password, or online account required.</p>
            </div>
            <Badge variant="live">This device</Badge>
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
            <Button type="submit" variant="primary">Save local name</Button>
          </form>
          {notice && (
            <p role="status" className={`gcc-alert ${notice.error ? 'gcc-alert-err' : 'gcc-alert-ok'}`}>
              {notice.text}
            </p>
          )}
        </Card>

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
              Use an email and password only if you want online Onyx communities, messaging, and friend presence. Your local game library stays offline on this device. Onyx never asks for your Steam or Epic password.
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
                Onyx has no verified, non-destructive boot manager integration on this system. OS handoff controls remain locked until validated safely.
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
