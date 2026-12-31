import { useState } from 'react';
import { Disc3, Minus, Pause, Play, Plus, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2 } from 'lucide-react';
import { useMusicStore } from '../../stores/useMusicStore';
import './MusicPlayer.css';

function timeLabel(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function Artwork({ url, loading }: { url: string | null; loading: boolean }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  return <div className="gcc-player-art" aria-hidden="true">
    {((url && !loaded && !failed) || (!url && loading)) && <span className="gcc-player-art-skeleton" />}
    {url && !failed ? <img src={url} alt="" onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
      : !loading && <Disc3 size={26} />}
  </div>;
}

/** A presentation-only player. MusicPlayback owns the audio element. */
export function MusicPlayer({ compact = false, onQueue }: { compact?: boolean; onQueue?: () => void }) {
  const store = useMusicStore();
  const [collapsed, setCollapsed] = useState(false);
  const track = store.queue[store.currentIndex];
  const progress = store.duration > 0 ? Math.min(store.currentTime, store.duration) : 0;
  return <div className={`gcc-music-player ${compact ? 'is-compact' : ''} ${collapsed ? 'is-collapsed' : ''}`}>
    <div className="gcc-player-bar">
      <Artwork key={`${track?.provider}:${track?.id}:${store.coverUrl}`} url={store.coverUrl} loading={store.coverLoading} />
      <div className={`gcc-player-eq ${store.isPlaying ? 'is-playing' : ''}`} aria-hidden="true"><i /><i /><i /><i /></div>
      <div className="gcc-player-title"><strong>{track?.title ?? 'Nothing playing'}</strong><small>{track?.artist ?? 'Audio Studio'}</small></div>
      <div className="gcc-player-controls">
        <button onClick={store.prev} aria-label="Previous track" disabled={!track}><SkipBack size={18} /></button>
        <button className="gcc-player-play" onClick={store.togglePlay} aria-label={store.isPlaying ? 'Pause' : 'Play'} disabled={!track}>{store.isPlaying ? <Pause size={18} /> : <Play size={18} />}</button>
        <button onClick={store.next} aria-label="Next track" disabled={!track}><SkipForward size={18} /></button>
      </div>
      <button className="gcc-player-collapse" onClick={() => setCollapsed(v => !v)} aria-expanded={!collapsed} aria-label={collapsed ? 'Expand player' : 'Collapse player'}>{collapsed ? <Plus size={18} /> : <Minus size={18} />}</button>
      {!collapsed && <input className="gcc-player-seek" type="range" aria-label={`Seek, ${timeLabel(progress)} of ${timeLabel(store.duration)}`} min={0} max={store.duration || 0} step={0.5} value={progress} disabled={!track || !store.duration} onChange={e => store.seek(Number(e.target.value))} style={{ '--progress': `${store.duration ? progress / store.duration * 100 : 0}%` } as React.CSSProperties} />}
    </div>
    {!collapsed && !compact && <details className="gcc-player-options"><summary>Playback options</summary>
      <div className="gcc-player-extras"><button onClick={store.toggleShuffle} aria-label="Shuffle" aria-pressed={store.shuffle} disabled={!track}><Shuffle size={16} /></button>
        <button onClick={store.cycleRepeat} aria-label={`Repeat: ${store.repeat}`} aria-pressed={store.repeat !== 'off'} disabled={!track}>{store.repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}</button>
        <Volume2 size={15} /><input type="range" min={0} max={1} step={0.02} value={store.volume} onChange={e => store.setVolume(Number(e.target.value))} aria-label="Volume" />
        {onQueue && <button onClick={onQueue}>Queue ({store.queue.length})</button>}</div>
    </details>}
  </div>;
}
