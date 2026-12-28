import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity, ArrowLeft, ArrowRight, Clock3, Download, Gamepad2, MessageCircle,
  Play, Settings2, Users,
} from 'lucide-react';
import { isTauri } from '@tauri-apps/api/core';
import { useGameStore } from '../../stores/useGameStore';
import { useCommunicationStore } from '../../stores/useCommunicationStore';
import { useLocalProfileStore } from '../../stores/useLocalProfileStore';
import { communicationService } from '../../services/communicationService';
import { mediaService, type Metrics } from '../../services/mediaService';
import { describeLaunchOutcome } from '../../services/libraryModel.mjs';
import type { Game, GameSession } from '../../types/game';
import { useEffectiveReducedMotion } from '../../hooks/useEffectiveReducedMotion';
import './HomePage.css';

type Friend = { id: string; state: string; display_name: string; username: string; online?: boolean };
type Community = { id: string; name: string; description?: string };
type NotificationList = { items: { payload: Record<string, unknown> }[] };

function gameArtwork(game: Game | undefined, kind: 'hero' | 'cover') {
  if (!game) return undefined;
  const steamId = game.provider_game_id.provider === 'steam'
    ? encodeURIComponent(game.provider_game_id.external_id)
    : undefined;
  if (kind === 'cover' && steamId) return `https://cdn.cloudflare.steamstatic.com/steam/apps/${steamId}/library_600x900.jpg`;
  if (game.banner_image) return game.banner_image;
  if (!steamId) return undefined;
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${steamId}/library_hero.jpg`;
}

function durationLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours === 0) return `${minutes} min`;
  return minutes ? `${hours}h ${minutes}m` : `${hours} hours`;
}

function sessionSummary(sessions: GameSession[], games: Game[]) {
  const played = new Map<string, number>();
  for (const session of sessions) {
    if (session.status === 'exited') played.set(session.game_id, (played.get(session.game_id) ?? 0) + session.playtime_seconds);
  }
  const game = [...games].sort((a, b) => (played.get(b.id) ?? 0) - (played.get(a.id) ?? 0))[0];
  const seconds = game ? played.get(game.id) ?? 0 : 0;
  return game && seconds > 0 ? { game, seconds } : null;
}

function Cover({ game }: { game: Game }) {
  const [failed, setFailed] = useState(false);
  const src = gameArtwork(game, 'cover');
  return (
    <div className="gcc-dash-cover">
      {src && !failed ? <img src={src} alt={`${game.title} cover art`} loading="lazy" onError={() => setFailed(true)} />
        : <span aria-hidden="true">{game.title.slice(0, 2).toUpperCase()}</span>}
    </div>
  );
}

function Metric({ label, value, percent }: { label: string; value: string; percent?: number | null }) {
  return (
    <div className="gcc-dash-metric">
      <div><span>{label}</span><strong>{value}</strong></div>
      {percent !== undefined && <div className="gcc-dash-meter"><motion.span initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(100, percent ?? 0))}%` }} /></div>}
    </div>
  );
}

export function HomePage({ onConnectAccount }: { onConnectAccount?: () => void }) {
  const games = useGameStore(s => s.games);
  const sessions = useGameStore(s => s.sessions);
  const loadSessions = useGameStore(s => s.loadSessions);
  const launchCurrentGame = useGameStore(s => s.launchCurrentGame);
  const setSelectedGame = useGameStore(s => s.setSelectedGame);
  const profile = useCommunicationStore(s => s.profile);
  const communicationStatus = useCommunicationStore(s => s.status);
  const localUsername = useLocalProfileStore(s => s.username);
  const { reducedMotion } = useEffectiveReducedMotion();
  const carousel = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [metricMessage, setMetricMessage] = useState('');
  const [friends, setFriends] = useState<Friend[]>([]);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [unreadByCommunity, setUnreadByCommunity] = useState<Record<string, number>>({});
  const [socialMessage, setSocialMessage] = useState('');
  const [launchMessage, setLaunchMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [socialPinned, setSocialPinned] = useState(false);
  const [socialHovered, setSocialHovered] = useState(false);
  const [isNarrowLayout, setIsNarrowLayout] = useState(() => window.matchMedia('(max-width: 760px)').matches);
  const socialOpen = isNarrowLayout || socialPinned || socialHovered;
  const [autoRotate, setAutoRotate] = useState(() => {
    try { return localStorage.getItem('gcc.home.autoRotate') === 'true'; } catch { return false; }
  });

  const featured = games.find(game => game.id === selectedId) ?? games[0];
  const played = useMemo(() => sessionSummary(sessions, games), [sessions, games]);
  const installed = useMemo(() => games.filter(game => game.is_installed), [games]);
  const carouselGames = installed.length ? installed : games;

  useEffect(() => {
    if (!games.length) { setSelectedId(null); return; }
    if (!selectedId || !games.some(game => game.id === selectedId)) setSelectedId(games[0].id);
  }, [games, selectedId]);

  useEffect(() => { void loadSessions(); }, [loadSessions]);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 760px)');
    const updateLayout = () => setIsNarrowLayout(query.matches);
    updateLayout();
    query.addEventListener('change', updateLayout);
    return () => query.removeEventListener('change', updateLayout);
  }, []);

  useEffect(() => {
    if (!isTauri()) {
      setMetricMessage('Live system metrics are available in the desktop app.');
      return;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const result = await mediaService.metrics();
        if (active) { setMetrics(result); setMetricMessage(''); }
      } catch (error) {
        if (active) setMetricMessage(String(error));
      } finally {
        if (active) timer = setTimeout(() => void poll(), 2500);
      }
    };
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (!profile || communicationStatus !== 'connected') {
      setFriends([]); setCommunities([]); setUnreadByCommunity({}); setSocialMessage('');
      return;
    }
    let active = true;
    void Promise.all([
      communicationService.api<Friend[]>('GET', '/v1/friends'),
      communicationService.api<Community[]>('GET', '/v1/communities'),
      communicationService.api<NotificationList>('GET', '/v1/notifications?unread=true'),
    ]).then(([friendRows, groupRows, notifications]) => {
      if (!active) return;
      setFriends(friendRows.filter(friend => friend.state === 'accepted'));
      setCommunities(groupRows);
      const counts: Record<string, number> = {};
      for (const notification of notifications.items ?? []) {
        const id = notification.payload.community_id;
        if (typeof id === 'string') counts[id] = (counts[id] ?? 0) + 1;
      }
      setUnreadByCommunity(counts);
      setSocialMessage('');
    }).catch(error => { if (active) setSocialMessage(String(error)); });
    return () => { active = false; };
  }, [profile, communicationStatus]);

  useEffect(() => {
    if (!autoRotate || reducedMotion || games.length < 2) return;
    const timer = window.setInterval(() => {
      setSelectedId(current => {
        const index = Math.max(0, games.findIndex(game => game.id === current));
        return games[(index + 1) % games.length].id;
      });
    }, 8000);
    return () => window.clearInterval(timer);
  }, [autoRotate, games, reducedMotion]);

  function selectGame(game: Game) {
    setSelectedId(game.id);
    setSelectedGame(game);
    setLaunchMessage('');
  }

  function stepGame(direction: -1 | 1) {
    if (games.length < 2) return;
    const index = Math.max(0, games.findIndex(game => game.id === featured?.id));
    selectGame(games[(index + direction + games.length) % games.length]);
  }

  async function launchFeatured() {
    if (!featured || !featured.is_installed || busy) return;
    setBusy(true); setLaunchMessage('');
    try { setLaunchMessage(describeLaunchOutcome(await launchCurrentGame(featured.id))); }
    catch (error) { setLaunchMessage(String(error)); }
    finally { setBusy(false); }
  }

  function toggleAutoRotate() {
    setAutoRotate(value => {
      const next = !value;
      try { localStorage.setItem('gcc.home.autoRotate', String(next)); } catch { /* Storage unavailable. */ }
      return next;
    });
  }

  function scrollCarousel(direction: -1 | 1) {
    carousel.current?.scrollBy({ left: direction * 430, behavior: reducedMotion ? 'instant' : 'smooth' });
  }

  const ramPercent = metrics && metrics.ram_total_mb > 0 ? metrics.ram_used_mb / metrics.ram_total_mb * 100 : null;
  const heroImage = gameArtwork(featured, 'hero');
  const mostPlayedImage = played ? gameArtwork(played.game, 'cover') : undefined;

  return (
    <div className={`gcc-dashboard ${socialOpen ? '' : 'is-social-collapsed'}`}>
      <main className="gcc-dashboard-main">
        <AnimatePresence initial={false}>
          {heroImage && <motion.div key={`ambient-${heroImage}`} className="gcc-dash-ambient" aria-hidden="true"
            initial={reducedMotion ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={reducedMotion ? undefined : { opacity: 0 }}
            transition={{ duration: reducedMotion ? 0 : .65 }} style={{ backgroundImage: `url("${heroImage}")` }} />}
        </AnimatePresence>
        <section className="gcc-dash-hero" aria-label="Featured game">
          {heroImage && <motion.div key={heroImage} className="gcc-dash-hero-art" aria-hidden="true"
            initial={reducedMotion ? false : { opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: .75 }}
            style={{ backgroundImage: `url("${heroImage}")` }} />}
          <div className="gcc-dash-hero-shade" />
          <AnimatePresence mode="wait">
            <motion.div key={featured?.id ?? 'empty'} className="gcc-dash-hero-copy"
              initial={reducedMotion ? false : { opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={reducedMotion ? undefined : { opacity: 0, x: -10 }} transition={{ duration: .28 }}>
              {featured ? <>
                <div className="gcc-dash-tags"><span>{featured.platform}</span><span>{featured.is_installed ? 'Installed' : 'Not installed'}</span></div>
                <h1>{featured.title}</h1>
                <p>{featured.is_installed ? `Ready to launch from your ${featured.platform} library.` : `Open ${featured.platform} to continue with this game.`}</p>
                <div className="gcc-dash-hero-actions">
                  <motion.button whileHover={reducedMotion ? undefined : { scale: 1.04 }} whileTap={reducedMotion ? undefined : { scale: .97 }} disabled={!featured.is_installed || busy} onClick={() => void launchFeatured()}><Play size={15} fill="currentColor" />{busy ? 'Starting…' : 'Play now'}</motion.button>
                  <button className="is-secondary" onClick={() => useGameStore.getState().setActiveTab('library')}>View library <ArrowRight size={15} /></button>
                  <button className="gcc-dash-rotate" aria-pressed={autoRotate} onClick={toggleAutoRotate}>{autoRotate ? 'Auto rotate on' : 'Auto rotate off'}</button>
                </div>
              </> : <>
                <div className="gcc-dash-tags"><span>GAMING CONTROL CENTER</span></div>
                <h1>Your library, ready.</h1>
                <p>Add games from a supported launcher or import an executable to start building your collection.</p>
                <div className="gcc-dash-hero-actions"><button onClick={() => useGameStore.getState().setActiveTab('library')}><Gamepad2 size={16} /> Open library</button></div>
              </>}
              {launchMessage && <p className="gcc-dash-launch-message" role="status">{launchMessage}</p>}
            </motion.div>
          </AnimatePresence>
          {games.length > 1 && <div className="gcc-dash-hero-controls">
            <button aria-label="Previous featured game" onClick={() => stepGame(-1)}><ArrowLeft size={16} /></button>
            <div>{games.map(game => <button key={game.id} aria-label={`Feature ${game.title}`} aria-current={game.id === featured?.id ? 'true' : undefined} onClick={() => selectGame(game)} />)}</div>
            <button aria-label="Next featured game" onClick={() => stepGame(1)}><ArrowRight size={16} /></button>
          </div>}
        </section>

        <section className="gcc-dash-library" aria-labelledby="gcc-dash-library-title">
          <div className="gcc-dash-section-head">
            <div><span className="gcc-dash-kicker">YOUR COLLECTION</span><h2 id="gcc-dash-library-title">Library</h2></div>
            <div className="gcc-dash-carousel-actions"><span>{carouselGames.length} {carouselGames.length === 1 ? 'game' : 'games'}</span><button onClick={() => scrollCarousel(-1)} aria-label="Scroll games left"><ArrowLeft size={15} /></button><button onClick={() => scrollCarousel(1)} aria-label="Scroll games right"><ArrowRight size={15} /></button></div>
          </div>
          {carouselGames.length ? <div className="gcc-dash-game-row" ref={carousel} tabIndex={0} aria-label="Game library carousel"
            onWheel={event => { if (carousel.current && Math.abs(event.deltaY) > Math.abs(event.deltaX)) { event.preventDefault(); carousel.current.scrollLeft += event.deltaY; } }}
            onKeyDown={event => { if (event.key === 'ArrowRight') { event.preventDefault(); stepGame(1); } if (event.key === 'ArrowLeft') { event.preventDefault(); stepGame(-1); } }}>
            {carouselGames.map((game, index) => <motion.button key={game.id} className={`gcc-dash-game-card ${featured?.id === game.id ? 'is-selected' : ''}`} onClick={() => selectGame(game)}
              initial={reducedMotion ? false : { opacity: 0, y: 9 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index * .035, .25) }} whileHover={reducedMotion ? undefined : { y: -3 }} aria-pressed={featured?.id === game.id} title={game.title}>
              <Cover game={game} /><span className="gcc-dash-game-title">{game.title}</span><span className="gcc-dash-game-meta">{game.platform}</span>
            </motion.button>)}
          </div> : <button className="gcc-dash-empty-library" onClick={() => useGameStore.getState().setActiveTab('library')}><Gamepad2 size={23} /><span>No games found yet</span><span>Open Library to scan or import games</span></button>}
        </section>

        <section className="gcc-dash-panels" aria-label="Dashboard information">
          <article className="gcc-dash-panel gcc-dash-performance">
            <div className="gcc-dash-panel-head"><h2><Activity size={16} /> Performance</h2><button onClick={() => useGameStore.getState().setActiveTab('performance')}>Details <ArrowRight size={13} /></button></div>
            <Metric label="CPU" value={metrics?.cpu_percent == null ? 'Unavailable' : `${metrics.cpu_percent.toFixed(0)}%`} percent={metrics?.cpu_percent} />
            <Metric label="GPU" value="Unavailable" />
            <Metric label="RAM" value={metrics ? `${(metrics.ram_used_mb / 1024).toFixed(1)} / ${(metrics.ram_total_mb / 1024).toFixed(1)} GB` : 'Unavailable'} percent={ramPercent} />
            {metricMessage && <p className="gcc-dash-panel-note">{metricMessage}</p>}
            <p className="gcc-dash-panel-note">FPS requires a frame-time collector that is not connected.</p>
          </article>

          <article className="gcc-dash-panel gcc-dash-most-played">
            <div className="gcc-dash-panel-head"><h2><Clock3 size={16} /> Most played</h2><button onClick={() => useGameStore.getState().setActiveTab('library')}>History <ArrowRight size={13} /></button></div>
            {played ? <div className="gcc-dash-played"><div className="gcc-dash-played-cover">{mostPlayedImage ? <img src={mostPlayedImage} alt={`${played.game.title} cover`} /> : <span>{played.game.title.slice(0, 2).toUpperCase()}</span>}</div><div><strong>{played.game.title}</strong><span>{durationLabel(played.seconds)} recorded</span><small>{played.game.platform}</small></div></div>
              : <div className="gcc-dash-panel-empty"><Gamepad2 size={22} /><span>No completed sessions yet</span><small>Playtime appears here after GCC records a game session.</small></div>}
          </article>

          <article className="gcc-dash-panel gcc-dash-downloads">
            <div className="gcc-dash-panel-head"><h2><Download size={16} /> Downloads</h2><button onClick={() => useGameStore.getState().setActiveTab('downloads')}>Open <ArrowRight size={13} /></button></div>
            <div className="gcc-dash-panel-empty"><Download size={22} /><span>No active downloads</span><small>Download management is not connected to a provider yet.</small></div>
          </article>
        </section>
      </main>

      <aside
        className={`gcc-dash-social ${socialOpen ? '' : 'is-collapsed'}`}
        aria-label="Social panel"
        onMouseEnter={() => setSocialHovered(true)}
        onMouseLeave={() => setSocialHovered(false)}
      >
        <div className="gcc-dash-social-head">
          {socialOpen && <h2>Social</h2>}
          <button
            aria-label={socialPinned ? 'Unpin social panel' : 'Pin social panel open'}
            aria-expanded={socialOpen}
            title={socialPinned ? 'Auto-collapse on leave' : 'Pin social panel open'}
            onClick={() => setSocialPinned(pinned => !pinned)}
          >{socialPinned ? '‹' : '›'}</button>
        </div>
        {socialOpen && <>
          <section className="gcc-dash-social-section"><div className="gcc-dash-social-title"><h3><Users size={14} /> Friends</h3><span>{friends.length || '—'}</span></div>
            {!profile ? <div className="gcc-dash-social-empty"><p>Sign in to see your GCC friends.</p>{onConnectAccount && <button onClick={onConnectAccount}>Connect account</button>}</div>
              : communicationStatus !== 'connected' ? <p className="gcc-dash-social-empty">Communication service is {communicationStatus}.</p>
                : socialMessage ? <p className="gcc-dash-social-empty">Friends could not load.</p>
                  : friends.length ? friends.slice(0, 7).map(friend => <div className="gcc-dash-friend" key={friend.id}><span className="gcc-dash-avatar">{(friend.display_name || friend.username).slice(0, 1).toUpperCase()}</span><span><strong>{friend.display_name || friend.username}</strong><small>{friend.online === undefined ? 'Friend' : friend.online ? 'Online' : 'Offline'}</small></span><i className={friend.online === undefined ? 'is-unknown' : friend.online ? 'is-online' : ''} /></div>)
                    : <p className="gcc-dash-social-empty">No accepted friends yet.</p>}
          </section>
          <section className="gcc-dash-social-section"><div className="gcc-dash-social-title"><h3><MessageCircle size={14} /> Groups</h3><button aria-label="Open communication" onClick={() => useGameStore.getState().setActiveTab('communication')}><ArrowRight size={13} /></button></div>
            {!profile ? <p className="gcc-dash-social-empty">Sign in to see your communities.</p>
              : communicationStatus !== 'connected' ? <p className="gcc-dash-social-empty">Groups are unavailable while offline.</p>
                : socialMessage ? <p className="gcc-dash-social-empty">Groups could not load.</p>
                  : communities.length ? communities.slice(0, 6).map(community => <button className="gcc-dash-group" key={community.id} onClick={() => useGameStore.getState().setActiveTab('communication')}><span><MessageCircle size={15} /></span><strong>{community.name}</strong>{(unreadByCommunity[community.id] ?? 0) > 0 && <i>{unreadByCommunity[community.id]}</i>}</button>)
                    : <p className="gcc-dash-social-empty">No communities yet.</p>}
          </section>
          <div className="gcc-dash-social-profile"><span className="gcc-dash-avatar">{(profile?.display_name || localUsername || 'G').slice(0, 1).toUpperCase()}</span><span><strong>{profile?.display_name || localUsername || 'Local player'}</strong><small>{profile ? 'GCC account' : 'This device'}</small></span><button aria-label="Open settings" onClick={() => useGameStore.getState().setActiveTab('settings')}><Settings2 size={15} /></button></div>
        </>}
        {!socialOpen && <div className="gcc-dash-social-icons" aria-hidden="true"><Users size={17} /><MessageCircle size={17} /><Settings2 size={17} /></div>}
      </aside>
    </div>
  );
}
