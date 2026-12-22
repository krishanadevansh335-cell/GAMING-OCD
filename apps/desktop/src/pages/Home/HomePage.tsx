import { ArrowRight, Gamepad2, Play, Sparkles } from 'lucide-react';
import { navItems } from '../../components/navigation/Sidebar';
import { useGameStore } from '../../stores/useGameStore';
import { useRoomStore } from '../../stores/useRoomStore';
import { useRecordingStore } from '../../stores/useRecordingStore';
import { describeLaunchOutcome } from '../../services/libraryModel.mjs';
import { useState } from 'react';

export function HomePage() {
  const { games, activeSession, launchCurrentGame, setActiveTab } = useGameStore();
  const connected = useRoomStore(s => s.connected);
  const recording = useRecordingStore(s => s.recording);
  const [launchMessage, setLaunchMessage] = useState('');
  const featured = games.find(game => game.is_installed && game.launch_action.kind !== 'unsupported');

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
        {activeSession && <div className="gcc-home-panel border border-cyan-700" role="status">
          <p className="font-semibold text-cyan-300">Launch · {'game_title' in activeSession ? activeSession.game_title : activeSession.game_id}</p>
          <p className="mt-1 text-xs text-neutral-400">
            {describeLaunchOutcome(activeSession)}
          </p>
        </div>}
        <section className="gcc-home-hero">
          <span className="gcc-badge">GAMING-OCD · v0.1</span>
          <h1>Welcome to GCC</h1>
          <p>Your gaming control center. Launch games, join voice rooms and manage your gaming setup in one place.</p>
          <div className="gcc-hero-actions">
            <button className="gcc-button gcc-button-primary" onClick={() => setActiveTab('library')}>
              <Gamepad2 size={18} /> Game Launcher <ArrowRight size={16} />
            </button>
            <button className="gcc-button gcc-button-secondary" onClick={() => setActiveTab('audio')}>Audio Studio</button>
          </div>
        </section>

        <section className="space-y-3" aria-labelledby="quick-access">
          <h2 id="quick-access" className="gcc-section-title">Quick Access</h2>
          <div className="gcc-quick-grid">
            {navItems.filter(item => item.id !== 'home').map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => setActiveTab(id)} className="gcc-quick-card">
                <Icon size={29} strokeWidth={1.7} />{label}
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-3" aria-labelledby="dashboard-heading">
          <h2 id="dashboard-heading" className="gcc-section-title">Dashboard</h2>
          <div className="grid gap-3 md:grid-cols-3">
            <div className="gcc-home-panel">
              <div className="mb-2 flex items-center gap-2 text-cyan-300"><Gamepad2 size={18} /> Library</div>
              <p className="text-2xl font-bold text-white">{games.length}</p>
              <p className="text-xs text-neutral-400">Saved library entries</p>
            </div>
            <div className="gcc-home-panel">
              <div className="mb-2 flex items-center gap-2 text-cyan-300"><Sparkles size={18} /> Session</div>
              <p className="text-xl font-bold text-white">{activeSession?.status === 'running' ? 'Running' : activeSession ? activeSession.status.replace('_', ' ') : 'Standby'}</p>
              <p className="text-xs text-neutral-400">{activeSession && 'game_title' in activeSession ? activeSession.game_title : 'No active game session reported'}</p>
            </div>
            <div className="gcc-home-panel">
              <div className="mb-2 flex items-center gap-2 text-cyan-300"><Sparkles size={18} /> Studio</div>
              <p className="text-xl font-bold text-white">{recording ? 'Recording' : connected ? 'Voice connected' : 'Standby'}</p>
              <p className="text-xs text-neutral-400">Audio and capture status</p>
            </div>
          </div>
          {featured && <div className="gcc-home-panel flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-xs uppercase tracking-wider text-neutral-400">Featured from library</p><h3 className="font-bold text-white">{featured.title}</h3></div>
            <button className="gcc-button gcc-button-primary" onClick={() => void launch()}><Play size={16} /> Launch game</button>
          </div>}
          {launchMessage && <p role="status" className="text-sm text-neutral-300">{launchMessage}</p>}
        </section>
      </div>
    </div>
  );
}
