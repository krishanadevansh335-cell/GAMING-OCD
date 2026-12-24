import { Activity, ArrowRight, Gamepad2, Play, Radio, Sparkles } from 'lucide-react';
import { navItems } from '../../components/navigation/Sidebar';
import { useGameStore } from '../../stores/useGameStore';
import { useRoomStore } from '../../stores/useRoomStore';
import { useRecordingStore } from '../../stores/useRecordingStore';
import { describeLaunchOutcome } from '../../services/libraryModel.mjs';
import { useEffect, useMemo, useState } from 'react';
import { Artwork } from '../../components/Artwork';
import { gameCoverUrl } from '../../services/artwork';
import { displayFontForGame } from '../../services/adaptiveTypography';
import { useAppearanceStore } from '../../stores/useAppearanceStore';

export function HomePage() {
  const { games, activeSession, launchCurrentGame, setActiveTab, setSelectedGame } = useGameStore();
  const typography = useAppearanceStore(s => s.typography);
  const connected = useRoomStore(s => s.connected);
  const recording = useRecordingStore(s => s.recording);
  const [launchMessage, setLaunchMessage] = useState('');
  const installedCount = games.filter(g => g.is_installed).length;
  const featuredGames = useMemo(() => games.filter(game => game.is_installed && game.launch_action.kind !== 'unsupported'), [games]);
  const [featuredIndex, setFeaturedIndex] = useState(0);
  const [rotating, setRotating] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const featured = featuredGames[featuredIndex % Math.max(featuredGames.length, 1)];
  const featuredArt = featured?.metadata?.background_art?.startsWith('https://')
    ? featured.metadata.background_art : featured ? gameCoverUrl(featured) : undefined;
  useEffect(() => {
    if (!rotating || featuredGames.length < 2) return;
    const timer = window.setInterval(() => setFeaturedIndex(index => (index + 1) % featuredGames.length), 30_000);
    return () => window.clearInterval(timer);
  }, [rotating, featuredGames.length]);

  async function launch() {
    if (!featured) return;
    try {
      const result = await launchCurrentGame(featured.id);
      setLaunchMessage(describeLaunchOutcome(result));
    } catch (error) { setLaunchMessage(String(error)); }
  }

  return (
    <div className="gcc-home">
      <div className="gcc-home-art" aria-hidden="true" />
      <div className="gcc-home-content">
        {activeSession && (
          <div className="gcc-home-panel flex flex-wrap items-center justify-between gap-3 border-emerald-700/60" role="status">
            <div>
              <p className="font-semibold text-emerald-300">
                Active launch · {'game_title' in activeSession ? activeSession.game_title : activeSession.game_id}
              </p>
              <p className="mt-0.5 text-xs text-neutral-400">{describeLaunchOutcome(activeSession)}</p>
            </div>
            <button className="gcc-btn" onClick={() => setActiveTab('session')}>Open session</button>
          </div>
        )}

        <section className="gcc-home-hero">
          <span className="gcc-badge">GAMING-OCD · v0.1</span>
          <h1>Welcome to GCC</h1>
          <p>Your gaming control center. Launch games, monitor performance, join voice rooms, and manage capture in one place.</p>
          <div className="gcc-hero-actions">
            <button className="gcc-button gcc-button-primary" onClick={() => setActiveTab('library')}>
              <Gamepad2 size={18} /> Game Launcher <ArrowRight size={16} />
            </button>
            <button className="gcc-button gcc-button-secondary" onClick={() => setActiveTab('performance')}>
              <Activity size={17} /> Performance
            </button>
          </div>
        </section>

        <section className="space-y-3" aria-labelledby="dashboard-heading">
          <h2 id="dashboard-heading" className="gcc-section-title">System Overview</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <button type="button" onClick={() => setActiveTab('library')} className="gcc-home-panel text-left">
              <div className="gcc-metric-label"><Gamepad2 size={15} className="text-emerald-400" /> Game Library</div>
              <p className="gcc-metric-value mt-2">{installedCount} <span className="text-sm font-normal text-neutral-400">/ {games.length}</span></p>
              <p className="gcc-metric-sub mt-1">Installed games across saved entries</p>
            </button>
            <button type="button" onClick={() => setActiveTab('session')} className="gcc-home-panel text-left">
              <div className="gcc-metric-label"><Sparkles size={15} className="text-emerald-400" /> Gaming Session</div>
              <p className="gcc-metric-value mt-2 capitalize">
                {activeSession?.status === 'running' ? 'Running' : activeSession ? activeSession.status.replace('_', ' ') : 'Standby'}
              </p>
              <p className="gcc-metric-sub mt-1 truncate">
                {activeSession && 'game_title' in activeSession ? activeSession.game_title : 'No active game session reported'}
              </p>
            </button>
            <button type="button" onClick={() => setActiveTab('streaming')} className="gcc-home-panel text-left">
              <div className="gcc-metric-label"><Radio size={15} className={recording ? 'text-rose-400' : 'text-emerald-400'} /> Studio &amp; Voice</div>
              <p className="gcc-metric-value mt-2">{recording ? 'Recording' : connected ? 'Voice Live' : 'Standby'}</p>
              <p className="gcc-metric-sub mt-1">Audio room and screen capture status</p>
            </button>
          </div>

          {featured && (
            <section className="gcc-featured-game" aria-label="Featured game">
              {featuredArt && <Artwork key={featuredArt} src={featuredArt} className="gcc-featured-art" />}
              <div className="gcc-featured-shade" aria-hidden="true" />
              <div className="gcc-featured-content">
                <span className="gcc-pill gcc-pill-emerald">Ready to play · {featured.platform}</span>
                <h3 className="gcc-game-display gcc-featured-title" style={{ fontFamily: displayFontForGame(featured, typography) }}>{featured.title}</h3>
                <div className="flex flex-wrap gap-2">
                  <button className="gcc-button gcc-button-primary" onClick={() => void launch()}><Play size={16} /> Launch game</button>
                  <button className="gcc-btn" onClick={() => { setSelectedGame(featured); setActiveTab('profiles'); }}>Details</button>
                </div>
              </div>
              {featuredGames.length > 1 && (
                <div className="gcc-featured-controls">
                  <span>{featuredIndex % featuredGames.length + 1} / {featuredGames.length}</span>
                  <button className="gcc-btn" onClick={() => setRotating(value => !value)}>{rotating ? 'Pause' : 'Resume'}</button>
                  <button className="gcc-btn" onClick={() => setFeaturedIndex(index => (index + 1) % featuredGames.length)}>Next</button>
                </div>
              )}
            </section>
          )}
          {launchMessage && <p role="status" className="gcc-alert">{launchMessage}</p>}
        </section>

        <section className="space-y-3" aria-labelledby="quick-access">
          <h2 id="quick-access" className="gcc-section-title">Quick Access</h2>
          <div className="gcc-quick-grid">
            {navItems.filter(item => item.id !== 'home').map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => setActiveTab(id)} className="gcc-quick-card">
                <Icon size={27} strokeWidth={1.7} />
                <span className="text-sm">{label}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
