import { useEffect, useMemo, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import {
  ArrowRight, ChevronRight, Gamepad2, Headphones, Heart, Volume2,
  MessageCircle, Pause, Play, SkipBack, SkipForward, Users, X,
} from 'lucide-react';
import { useGameStore } from '../../stores/useGameStore';
import { useMusicStore } from '../../stores/useMusicStore';
import { musicService } from '../../services/musicService';
import { useCommunicationStore } from '../../stores/useCommunicationStore';
import { communicationService } from '../../services/communicationService';
import { describeLaunchOutcome } from '../../services/libraryModel.mjs';
import { cachedArtwork, gameCoverUrl, isArtworkReference } from '../../services/artwork';
import { Artwork } from '../../components/Artwork';
import type { Game, GameSession } from '../../types/game';
import { Skeleton } from '../../components/Skeleton';
import { NumberTicker } from '../../components/motion';
import { useDailyDashboardArtwork } from '../../hooks/useDailyDashboardArtwork';
import emberWarriorArt from '../../assets/dashboard/ember-warrior.png';
import scarletBloomArt from '../../assets/dashboard/scarlet-bloom.png';
import heroForestArt from '../../assets/hero-forest-crimson.jpg';
import waveForestArt from '../../assets/wave-forest-crimson.jpg';
import discoverValleyArt from '../../assets/discover-valley.jpg';
import socialPineArt from '../../assets/social-pine-mist.jpg';
import './HomePage.css';

const FALLBACK_ARTWORKS = [
  emberWarriorArt,
  scarletBloomArt,
  heroForestArt,
  waveForestArt,
  discoverValleyArt,
  socialPineArt,
];

function fallbackArtForGame(game: Game): string {
  let hash = 0;
  const key = game.id || game.title;
  for (let i = 0; i < key.length; i++) {
    hash = ((hash << 5) - hash + key.charCodeAt(i)) | 0;
  }
  return FALLBACK_ARTWORKS[Math.abs(hash) % FALLBACK_ARTWORKS.length];
}

type HomeFriend = { id: string; state: string; display_name: string; username: string; online?: boolean };
type HomeCommunity = { id: string; name: string; description?: string };
type HomeNotifications = { items: { payload: Record<string, unknown> }[] };

function gameHeroUrl(game: Game | undefined) {
  if (!game) return undefined;
  const artwork = game.metadata?.background_art || game.banner_image;
  if (isArtworkReference(artwork)) return artwork;
  const id = game.provider_game_id.external_id;
  if (game.platform === 'Steam' && /^\d{1,10}$/.test(id)) {
    return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero.jpg`;
  }
  return gameCoverUrl(game);
}

function durationLabel(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours === 0) return `${minutes} min`;
  return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
}

function sessionSummary(sessions: GameSession[], games: Game[]) {
  const played = new Map<string, number>();
  for (const session of sessions) {
    if (session.status === 'exited') played.set(session.game_id, (played.get(session.game_id) ?? 0) + session.playtime_seconds);
  }
  return [...games].map(game => ({ game, seconds: played.get(game.id) ?? 0 }))
    .filter(entry => entry.seconds > 0).sort((a, b) => b.seconds - a.seconds).slice(0, 3);
}

function CoverTile({ game, className = '' }: { game: Game; className?: string }) {
  const src = gameCoverUrl(game);
  const fallback = fallbackArtForGame(game);
  return (
    <div className={`gcc-poster-cover ${className}`}>
      <img src={fallback} alt="" aria-hidden="true" className="gcc-poster-cover-fallback" />
      {src && <Artwork src={src} alt={`${game.title} cover art`} className="gcc-poster-cover-img" />}
    </div>
  );
}

export function HomePage({ onConnectAccount }: { onConnectAccount?: () => void }) {
  const games = useGameStore(s => s.games);
  const loadingLibrary = useGameStore(s => s.isLoading && s.games.length === 0);
  const sessions = useGameStore(s => s.sessions);
  const loadSessions = useGameStore(s => s.loadSessions);
  const launchCurrentGame = useGameStore(s => s.launchCurrentGame);
  const setSelectedGame = useGameStore(s => s.setSelectedGame);
  const setActiveTab = useGameStore(s => s.setActiveTab);
  const profile = useCommunicationStore(s => s.profile);
  const communicationStatus = useCommunicationStore(s => s.status);

  const [activeIndex, setActiveIndex] = useState(0);
  const [spotlightIndex, setSpotlightIndex] = useState(0);
  const [pauseSpotlight, setPauseSpotlight] = useState(false);
  const [pauseGallery, setPauseGallery] = useState(false);
  const [launchMessage, setLaunchMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [heroSource, setHeroSource] = useState<{ gameId: string; src: string } | undefined>(undefined);
  const [socialPopup, setSocialPopup] = useState<'friends' | 'groups' | null>(null);
  const [friends, setFriends] = useState<HomeFriend[]>([]);
  const [communities, setCommunities] = useState<HomeCommunity[]>([]);
  const [unreadByCommunity, setUnreadByCommunity] = useState<Record<string, number>>({});
  const [socialError, setSocialError] = useState('');
  const socialPopupRef = useRef<HTMLDivElement>(null);

  const installed = useMemo(() => games.filter(g => g.is_installed), [games]);
  const galleryGames = installed.length ? installed : games;
  const safeIndex = galleryGames.length ? activeIndex % galleryGames.length : 0;
  const featured = galleryGames[safeIndex] ?? games[0];

  const played = useMemo(() => sessionSummary(sessions, games), [sessions, games]);
  const totalPlaytime = useMemo(
    () => sessions.reduce((sum, s) => sum + (s.status === 'exited' ? Math.max(0, s.playtime_seconds) : 0), 0),
    [sessions],
  );
  const featuredSeconds = useMemo(
    () => sessions.reduce((sum, s) => sum + (featured && s.game_id === featured.id && s.status === 'exited' ? s.playtime_seconds : 0), 0),
    [sessions, featured],
  );

  const spotlightList = played.length ? played : galleryGames.slice(0, 3).map(game => ({ game, seconds: 0 }));
  const safeSpotlight = spotlightList.length ? spotlightIndex % spotlightList.length : 0;
  const spotlight = spotlightList[safeSpotlight];

  const maxBarSeconds = Math.max(1, played[0]?.seconds ?? 1);
  const statBars = [0, 1, 2].map(i => {
    const entry = played[i];
    if (!entry) return { height: 22 + i * 16, label: '—', title: 'No recorded playtime', empty: true };
    return {
      height: Math.max(24, Math.round((entry.seconds / maxBarSeconds) * 100)),
      label: durationLabel(entry.seconds),
      title: `${entry.game.title} · ${durationLabel(entry.seconds)}`,
      empty: false,
    };
  });

  const music = useMusicStore(s => s.queue[s.currentIndex]);
  const musicPlaying = useMusicStore(s => s.isPlaying);
  const musicTime = useMusicStore(s => s.currentTime);
  const musicDuration = useMusicStore(s => s.duration);
  const musicCover = useMusicStore(s => s.coverUrl);
  const musicVolume = useMusicStore(s => s.volume);
  const seekMusic = useMusicStore(s => s.seek);
  const setMusicVolume = useMusicStore(s => s.setVolume);
  const [musicFavorite, setMusicFavorite] = useState(false);
  useEffect(() => {
    let active = true;
    setMusicFavorite(false);
    if (music && isTauri()) void musicService.activity().then(items => {
      if (active) setMusicFavorite(items.some(item => item.track.id === music.id && item.track.provider === music.provider && item.favorite));
    }).catch(() => {});
    return () => { active = false; };
  }, [music?.id, music?.provider]);
  const toggleMusic = useMusicStore(s => s.togglePlay);
  const previousMusic = useMusicStore(s => s.prev);
  const nextMusic = useMusicStore(s => s.next);

  const dailyArtwork = useDailyDashboardArtwork();
  const rawHeroUrl = gameHeroUrl(featured);
  const resolvedHero = featured && heroSource?.gameId === featured.id ? heroSource.src : undefined;
  const featuredHero = resolvedHero || (featured ? fallbackArtForGame(featured) : dailyArtwork);
  const ambientArtwork = featuredHero || dailyArtwork;

  useEffect(() => {
    if (!featured || !rawHeroUrl) { setHeroSource(undefined); return; }
    let cancelled = false;
    void cachedArtwork(rawHeroUrl)
      .then(src => { if (!cancelled) setHeroSource({ gameId: featured.id, src }); })
      .catch(() => { if (!cancelled) setHeroSource({ gameId: featured.id, src: rawHeroUrl }); });
    return () => { cancelled = true; };
  }, [rawHeroUrl, featured?.id]);

  useEffect(() => {
    if (!profile || communicationStatus !== 'connected') {
      setFriends([]); setCommunities([]); setUnreadByCommunity({}); setSocialError('');
      return;
    }
    let active = true;
    void Promise.all([
      communicationService.api<HomeFriend[]>('GET', '/v1/friends'),
      communicationService.api<HomeCommunity[]>('GET', '/v1/communities'),
      communicationService.api<HomeNotifications>('GET', '/v1/notifications?unread=true'),
    ]).then(([friendRows, groupRows, notifications]) => {
      if (!active) return;
      setFriends(friendRows.filter(f => f.state === 'accepted'));
      setCommunities(groupRows);
      const counts: Record<string, number> = {};
      for (const n of notifications.items ?? []) {
        const id = n.payload.community_id;
        if (typeof id === 'string') counts[id] = (counts[id] ?? 0) + 1;
      }
      setUnreadByCommunity(counts);
      setSocialError('');
    }).catch(err => { if (active) setSocialError(String(err)); });
    return () => { active = false; };
  }, [profile, communicationStatus]);

  const totalUnread = Object.values(unreadByCommunity).reduce((sum, n) => sum + n, 0);
  const onlineFriends = friends.filter(f => f.online).length;

  useEffect(() => { void loadSessions(); }, [loadSessions]);

  // Auto-rotate Most Played spotlight every 3 seconds (pauses on hover)
  useEffect(() => {
    if (pauseSpotlight || spotlightList.length < 2) return;
    const timer = window.setInterval(() => {
      setSpotlightIndex(i => (i + 1) % spotlightList.length);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [pauseSpotlight, spotlightList.length]);

  // Auto-rotate Continue Playing & Hero poster every 4 seconds (pauses on hover)
  useEffect(() => {
    if (pauseGallery || galleryGames.length < 2) return;
    const timer = window.setInterval(() => {
      setActiveIndex(i => (i + 1) % galleryGames.length);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [pauseGallery, galleryGames.length]);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (!socialPopupRef.current?.contains(e.target as Node)) {
        setSocialPopup(null);
      }
    }
    function onShortcut(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setSocialPopup(null);
      }
    }
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onShortcut);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onShortcut);
    };
  }, []);

  async function launchGame(game: Game | undefined) {
    if (!game || !game.is_installed || busy) return;
    setBusy(true); setLaunchMessage('');
    try { setLaunchMessage(describeLaunchOutcome(await launchCurrentGame(game.id))); }
    catch (error) { setLaunchMessage(String(error)); }
    finally { setBusy(false); }
  }

  function nextFeatured() {
    if (galleryGames.length > 1) setActiveIndex(i => (i + 1) % galleryGames.length);
  }

  const musicPct = musicDuration > 0 ? Math.min(100, (musicTime / musicDuration) * 100) : 0;

  return (
    <div className="gcc-poster-home">
      {/* Selected game art becomes the softened full-bleed atmosphere. */}
      {ambientArtwork && (
        <div
          key={`backdrop-${featured?.id ?? 'daily'}-${ambientArtwork}`}
          className="gcc-poster-backdrop"
          aria-hidden="true"
          style={{ backgroundImage: `url("${ambientArtwork}")` }}
        />
      )}
      <div className="gcc-poster-atmosphere" aria-hidden="true" />
      <div className="gcc-vibe-orb orb-a" aria-hidden="true" />
      <div className="gcc-vibe-orb orb-b" aria-hidden="true" />

      <div className="gcc-poster-canvas">
        {/* LEFT SCULPTED COLUMN: 2 Warm Frosted Beige Capsules */}
        <aside className="gcc-poster-left" aria-label="Statistics and spotlight">
          {/* Top Capsule — Playtime Statistics with 3 sculptural pill bars */}
          <button
            type="button"
            className="gcc-beige-capsule gcc-cap-stats"
            onClick={() => setActiveTab('session')}
            title="View session statistics"
          >
            <div className="gcc-cap-stats-number">
              {totalPlaytime >= 3600 ? (
                <>
                  <strong><NumberTicker value={totalPlaytime / 3600} decimals={1} /></strong>
                  <span>/ HRS</span>
                </>
              ) : (
                <>
                  <strong><NumberTicker value={Math.floor(totalPlaytime / 60)} /></strong>
                  <span>/ MIN</span>
                </>
              )}
            </div>
            <small className="gcc-cap-kicker">TOTAL PLAYTIME</small>
            <div className="gcc-cap-bars" aria-hidden="true">
              {statBars.map((bar, i) => (
                <span key={i} className={`gcc-cap-bar bar-${i}${bar.empty ? ' is-empty' : ''}`} title={bar.title}>
                  <i style={{ height: `${bar.height}%` }} />
                </span>
              ))}
            </div>
          </button>

          {/* Bottom Capsule — Most Played Spotlight (auto-cycles every 3s) */}
          <section
            className="gcc-beige-capsule gcc-cap-spotlight"
            aria-label="Most played spotlight"
            onMouseEnter={() => setPauseSpotlight(true)}
            onMouseLeave={() => setPauseSpotlight(false)}
          >
            <div className="gcc-cap-spot-head">
              <h3>MOST PLAYED</h3>
              {spotlightList.length > 1 && (
                <div className="gcc-cap-spot-dots">
                  {spotlightList.map((entry, idx) => (
                    <button
                      key={entry.game.id}
                      type="button"
                      aria-label={`Show rank ${idx + 1}: ${entry.game.title}`}
                      className={idx === safeSpotlight ? 'is-active' : ''}
                      onClick={() => setSpotlightIndex(idx)}
                    />
                  ))}
                </div>
              )}
            </div>

            {spotlight ? (
              <div key={`spot-${spotlight.game.id}`} className="gcc-spot-swap">
                <div className="gcc-cap-spot-meta">
                  <span className="gcc-cap-spot-rank">#{safeSpotlight + 1}</span>
                  <span>{spotlight.game.platform}</span>
                </div>
                <button
                  type="button"
                  className="gcc-cap-spot-art-btn"
                  onClick={() => { setSelectedGame(spotlight.game); setActiveTab('profiles'); }}
                >
                  <CoverTile game={spotlight.game} className="gcc-cap-spot-cover" />
                  <span className="gcc-cap-spot-rank-badge" aria-hidden="true">#{safeSpotlight + 1}</span>
                </button>
                <div className="gcc-cap-spot-copy">
                  <strong>{spotlight.game.title}</strong>
                  <small>
                    {spotlight.seconds > 0
                      ? durationLabel(spotlight.seconds)
                      : 'Ready to track'}
                  </small>
                  <span className="gcc-cap-spot-bar" aria-hidden="true">
                    <i style={{ width: `${spotlight.seconds > 0 ? Math.max(12, Math.round((spotlight.seconds / maxBarSeconds) * 100)) : 18}%` }} />
                  </span>
                </div>
                <div className="gcc-cap-spot-foot">
                  <button
                    type="button"
                    className="gcc-cap-spot-play"
                    disabled={!spotlight.game.is_installed || busy}
                    onClick={() => void launchGame(spotlight.game)}
                    aria-label={`Play ${spotlight.game.title}`}
                  >
                    <Play size={12} fill="currentColor" /> Play
                  </button>
                  <button
                    type="button"
                    className="gcc-cap-spot-link"
                    onClick={() => { setSelectedGame(spotlight.game); setActiveTab('profiles'); }}
                  >
                    Details <ArrowRight size={12} />
                  </button>
                </div>
              </div>
            ) : (
              <p className="gcc-cap-empty">Scan games in Library to populate your spotlight.</p>
            )}
          </section>
        </aside>

        {/* CENTER SCULPTED HERO POSTER */}
        <section
          className="gcc-poster-center"
          aria-label="Featured game"
          onMouseEnter={() => setPauseGallery(true)}
          onMouseLeave={() => setPauseGallery(false)}
        >
          <div className="gcc-poster-frame">
            {featuredHero && (
              <div
                key={`hero-${featuredHero}`}
                className="gcc-poster-art"
                aria-hidden="true"
                style={{ backgroundImage: `url("${featuredHero}")` }}
              />
            )}
            <div className="gcc-poster-scrim" aria-hidden="true" />

            {/* Pinned Callout #1 (upper-right): Music Mini-Pill */}
            <div className="gcc-pin-card gcc-pin-music">
              <span className="gcc-pin-anchor is-right" aria-hidden="true" />
              <div className="gcc-pin-music-row">
                <span className={`gcc-pin-music-badge${musicPlaying ? ' is-playing' : ''}`}>
                  {musicCover ? <img src={musicCover} alt="" /> : <Headphones size={15} />}
                </span>
                <div className="min-w-0 flex-1">
                  <strong>{music?.title ?? 'AUDIO STUDIO'}</strong>
                  <small>{music ? music.artist : 'Local & Navidrome'}</small>
                </div>
                <button type="button" className="gcc-pin-close" onClick={() => setActiveTab('audio')} aria-label="Open Audio Studio" title="Open Audio Studio">
                  <ArrowRight size={12} />
                </button>
              </div>
              <div className="gcc-pin-music-bottom">
                <div className={`gcc-pin-eq${musicPlaying ? ' is-playing' : ''}`} aria-hidden="true">
                  <span /><span /><span /><span /><span />
                </div>
                <div className="gcc-pin-controls">
                  <button type="button" disabled={!music} onClick={previousMusic} aria-label="Previous track"><SkipBack size={12} /></button>
                  <button type="button" className="is-main" disabled={!music} onClick={toggleMusic} aria-label={musicPlaying ? 'Pause' : 'Play'}>
                    {musicPlaying ? <Pause size={12} /> : <Play size={12} fill="currentColor" />}
                  </button>
                  <button type="button" disabled={!music} onClick={nextMusic} aria-label="Next track"><SkipForward size={12} /></button>
                </div>
              </div>
              {music && (
                <>
                  <input className="gcc-pin-seek" type="range" min={0} max={musicDuration || 1} step={0.5}
                    value={Math.min(musicTime, musicDuration || 1)} aria-label="Music playback position"
                    onChange={e => seekMusic(Number(e.target.value))} style={{ '--music-progress': `${musicPct}%` } as React.CSSProperties} />
                  <div className="gcc-pin-music-options">
                    <button aria-label={musicFavorite ? 'Remove favorite' : 'Favorite track'} aria-pressed={musicFavorite} onClick={() => {
                      const favorite = !musicFavorite;
                      void musicService.recordActivity(music, false, favorite).then(() => setMusicFavorite(favorite))
                        .catch(error => useMusicStore.getState().setError(String(error)));
                    }}><Heart size={13} fill={musicFavorite ? 'currentColor' : 'none'} /></button>
                    <Volume2 size={13} />
                    <input aria-label="Music volume" type="range" min={0} max={1} step={0.02} value={musicVolume}
                      onChange={e => setMusicVolume(Number(e.target.value))} />
                    <small>{Math.floor(musicTime / 60)}:{String(Math.floor(musicTime % 60)).padStart(2, '0')} / {Math.floor(musicDuration / 60)}:{String(Math.floor(musicDuration % 60)).padStart(2, '0')}</small>
                  </div>
                </>
              )}
            </div>

            {/* Pinned Callout #2 (mid-left): Featured Game Snapshot */}
            {featured && (
              <div className="gcc-pin-card gcc-pin-status">
                <span className="gcc-pin-anchor is-left" aria-hidden="true" />
                <CoverTile game={featured} className="gcc-pin-thumb" />
                <div className="min-w-0 flex-1">
                  <strong>{featured.platform.toUpperCase()}</strong>
                  <small>
                    {featured.is_installed ? 'Ready to launch' : 'Not installed'}
                    {featuredSeconds > 0 ? ` · ${durationLabel(featuredSeconds)}` : ''}
                  </small>
                </div>
                <span className={`gcc-pin-dot${featured.is_installed ? ' is-live' : ''}`} aria-hidden="true" />
              </div>
            )}

            {/* Next Game Circular Arrow */}
            {galleryGames.length > 1 && (
              <button
                type="button"
                className="gcc-poster-next"
                onClick={nextFeatured}
                aria-label="Next featured game"
                title="Next game"
              >
                <ChevronRight size={20} />
              </button>
            )}

            {/* Editorial Poster Title + Bottom Progress Dashes */}
            <div key={featured?.id ?? 'empty'} className="gcc-poster-title-block">
              {loadingLibrary ? (
                <Skeleton style={{ width: 280, height: 52 }} />
              ) : featured ? (
                <>
                  <h1>{featured.title}</h1>
                  {launchMessage && <p className="gcc-poster-notice" role="status">{launchMessage}</p>}
                </>
              ) : (
                <h1>ONYX LUNCHER</h1>
              )}
            </div>

            {galleryGames.length > 1 && (
              <div className="gcc-poster-dashes" aria-label="Featured game progress">
                {galleryGames.slice(0, 6).map((g, idx) => (
                  <button
                    key={g.id}
                    type="button"
                    aria-label={`Select ${g.title}`}
                    aria-current={idx === safeIndex ? 'true' : undefined}
                    className={idx === safeIndex ? 'is-active' : ''}
                    onClick={() => setActiveIndex(idx)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Bottom-right carved vertical pill pocket — Play Game + Platform */}
          <div className="gcc-notch-action">
            <button
              type="button"
              className="gcc-action-play"
              disabled={!featured?.is_installed || busy}
              onClick={() => void launchGame(featured)}
              aria-label={featured ? `Play ${featured.title}` : 'Play game'}
              title={featured ? `Play ${featured.title}` : 'Play game'}
            >
              <span className="gcc-action-pulse" aria-hidden="true" />
              <Play size={22} fill="currentColor" />
            </button>
            <button
              type="button"
              className="gcc-action-avatar"
              onClick={() => {
                if (featured) { setSelectedGame(featured); setActiveTab('profiles'); }
                else setActiveTab('library');
              }}
              aria-label={featured ? `${featured.title} details` : 'Open library'}
              title={featured ? `${featured.title} details` : 'Open library'}
            >
              {featured ? <CoverTile game={featured} className="gcc-action-cover" /> : <Gamepad2 size={20} />}
            </button>
          </div>
        </section>

        {/* RIGHT TALL STADIUM CAPSULE — Continue Playing Gallery (auto-cycles every 4s) */}
        <aside
          className="gcc-beige-capsule gcc-poster-right"
          aria-label="Continue playing gallery"
          onMouseEnter={() => setPauseGallery(true)}
          onMouseLeave={() => setPauseGallery(false)}
        >
          <div className="gcc-gallery-head">
            <h3>CONTINUE<br />PLAYING</h3>
          </div>

          <div className="gcc-gallery-list">
            {loadingLibrary ? (
              Array.from({ length: 3 }, (_, i) => (
                <Skeleton key={i} className="gcc-gallery-skel" pixel />
              ))
            ) : galleryGames.length ? (
              galleryGames.slice(0, 6).map((game, idx) => {
                const isActive = idx === safeIndex;
                const shape = idx % 3 === 2 ? 'is-circle' : 'is-squircle';
                return (
                  <button
                    key={game.id}
                    type="button"
                    className={`gcc-gallery-item ${shape}${isActive ? ' is-active' : ''}`}
                    style={{ '--item-delay': `${idx * 55}ms` } as React.CSSProperties}
                    title={game.title}
                    aria-label={game.title}
                    aria-pressed={isActive}
                    onClick={() => setActiveIndex(idx)}
                    onDoubleClick={() => { setSelectedGame(game); setActiveTab('profiles'); }}
                  >
                    <CoverTile game={game} className="gcc-gallery-cover" />
                    <span className="gcc-gallery-caption">{game.title}</span>
                  </button>
                );
              })
            ) : (
              <button type="button" className="gcc-gallery-empty" onClick={() => setActiveTab('library')}>
                <Gamepad2 size={22} />
                <span>Add games</span>
              </button>
            )}
          </div>

          <button type="button" className="gcc-gallery-foot" onClick={() => setActiveTab('library')}>
            <span>SCROLL FOR MORE</span>
            <strong>VIEW LIBRARY</strong>
          </button>

          {/* Friends & Groups Popup Triggers below Continue Playing */}
          <div className="gcc-gallery-social" ref={socialPopupRef}>
            <div className="gcc-gallery-social-btns">
              <button
                type="button"
                className={`gcc-gallery-social-btn${socialPopup === 'friends' ? ' is-active' : ''}`}
                onClick={() => setSocialPopup(cur => cur === 'friends' ? null : 'friends')}
                aria-label="Friends"
                aria-expanded={socialPopup === 'friends'}
                title="Friends"
              >
                <Users size={16} />
                {onlineFriends > 0 && <i className="gcc-social-mini-dot is-online" aria-hidden="true" />}
              </button>
              <button
                type="button"
                className={`gcc-gallery-social-btn${socialPopup === 'groups' ? ' is-active' : ''}`}
                onClick={() => setSocialPopup(cur => cur === 'groups' ? null : 'groups')}
                aria-label="Groups"
                aria-expanded={socialPopup === 'groups'}
                title="Groups"
              >
                <MessageCircle size={16} />
                {totalUnread > 0 && <i className="gcc-social-mini-dot is-unread" aria-hidden="true" />}
              </button>
            </div>
            <span className="gcc-gallery-social-label">SOCIAL</span>

            {socialPopup && (
              <div className="gcc-home-social-popup" role="dialog" aria-label={socialPopup === 'friends' ? 'Friends' : 'Groups'}>
                <div className="gcc-home-social-popup-head">
                  <div className="flex items-center gap-2">
                    <span className="gcc-popup-icon-badge" aria-hidden="true">
                      {socialPopup === 'friends' ? <Users size={13} /> : <MessageCircle size={13} />}
                    </span>
                    <div>
                      <strong>{socialPopup === 'friends' ? 'Friends' : 'Groups'}</strong>
                      <small className="gcc-popup-sub">
                        {socialPopup === 'friends'
                          ? `${onlineFriends} online · ${friends.length} total`
                          : `${communities.length} communities${totalUnread ? ` · ${totalUnread} unread` : ''}`}
                      </small>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button type="button" className="gcc-popup-link" onClick={() => { setSocialPopup(null); setActiveTab('communication'); }}>
                      Open →
                    </button>
                    <button type="button" className="gcc-popup-close" onClick={() => setSocialPopup(null)} aria-label="Close">
                      <X size={13} />
                    </button>
                  </div>
                </div>
                {!profile ? (
                  <div className="gcc-home-social-popup-empty">
                    <p>Sign in to see your {socialPopup}.</p>
                    {onConnectAccount && (
                      <button type="button" className="gcc-cap-spot-play" onClick={() => { setSocialPopup(null); onConnectAccount(); }}>
                        Connect account
                      </button>
                    )}
                  </div>
                ) : communicationStatus !== 'connected' ? (
                  <p className="gcc-home-social-popup-empty">Social is {communicationStatus}.</p>
                ) : socialError ? (
                  <p className="gcc-home-social-popup-empty">Could not load {socialPopup}.</p>
                ) : socialPopup === 'friends' ? (
                  friends.length ? (
                    <div className="gcc-home-social-popup-list">
                      {friends.slice(0, 8).map(friend => {
                        const name = friend.display_name || friend.username;
                        return (
                          <button key={friend.id} type="button" className="gcc-home-social-row" onClick={() => { setSocialPopup(null); setActiveTab('communication'); }}>
                            <span className="gcc-home-social-avatar">{name.slice(0, 1).toUpperCase()}</span>
                            <span className="min-w-0 flex-1 text-left">
                              <strong className="block truncate">{name}</strong>
                              <small>{friend.online === undefined ? 'Friend' : friend.online ? 'Online' : 'Offline'}</small>
                            </span>
                            <i className={`gcc-home-social-dot${friend.online ? ' is-online' : ''}`} aria-hidden="true" />
                          </button>
                        );
                      })}
                    </div>
                  ) : <p className="gcc-home-social-popup-empty">No accepted friends yet.</p>
                ) : (
                  communities.length ? (
                    <div className="gcc-home-social-popup-list">
                      {communities.slice(0, 6).map(community => (
                        <button key={community.id} type="button" className="gcc-home-social-row" onClick={() => { setSocialPopup(null); setActiveTab('communication'); }}>
                          <span className="gcc-home-social-avatar is-group"><MessageCircle size={13} /></span>
                          <span className="min-w-0 flex-1 text-left">
                            <strong className="block truncate">{community.name}</strong>
                            <small>{(unreadByCommunity[community.id] ?? 0) > 0 ? `${unreadByCommunity[community.id]} unread` : 'Group'}</small>
                          </span>
                          {(unreadByCommunity[community.id] ?? 0) > 0 && <span className="gcc-home-unread">{unreadByCommunity[community.id]}</span>}
                        </button>
                      ))}
                    </div>
                  ) : <p className="gcc-home-social-popup-empty">No groups yet.</p>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
