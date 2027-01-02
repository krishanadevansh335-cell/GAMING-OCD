import { useEffect, useState } from 'react';
import { Disc3, Maximize2, Minus, Pause, Play, Plus, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react';
import { useMusicStore } from '../../stores/useMusicStore';
import './MusicPlayer.css';

function timeLabel(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

function Artwork({ url, loading, onColor }: { url: string | null; loading: boolean; onColor?: (color: string) => void }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  return <div className="gcc-player-art" aria-hidden="true">
    {((url && !loaded && !failed) || (!url && loading)) && <span className="gcc-player-art-skeleton" />}
    {url && !failed ? <img src={url} alt="" onLoad={event => {
      setLoaded(true);
      if (!onColor) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 12;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return;
        context.drawImage(event.currentTarget, 0, 0, 12, 12);
        const pixels = context.getImageData(0, 0, 12, 12).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < pixels.length; i += 4) { r += pixels[i]; g += pixels[i + 1]; b += pixels[i + 2]; }
        onColor(`rgb(${Math.round(r / 144)} ${Math.round(g / 144)} ${Math.round(b / 144)})`);
      } catch { /* Cross-origin artwork cannot always be sampled. */ }
    }} onError={() => setFailed(true)} />
      : !loading && <Disc3 size={26} />}
  </div>;
}

/** A presentation-only player. MusicPlayback owns the audio element. */
export function MusicPlayer({ compact = false, onQueue }: { compact?: boolean; onQueue?: () => void }) {
  const store = useMusicStore();
  const [collapsed, setCollapsed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [fullWindow, setFullWindow] = useState(false);
  const [artColor, setArtColor] = useState<string | null>(null);
  useEffect(() => { setArtColor(null); }, [store.coverUrl]);
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpanded(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [expanded]);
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
      <button onClick={() => setExpanded(true)} aria-label="Open expanded player" className="gcc-player-expand"><Maximize2 size={16} /></button>
      {!collapsed && <input className="gcc-player-seek" type="range" aria-label={`Seek, ${timeLabel(progress)} of ${timeLabel(store.duration)}`} min={0} max={store.duration || 0} step={0.5} value={progress} disabled={!track || !store.duration} onChange={e => store.seek(Number(e.target.value))} style={{ '--progress': `${store.duration ? progress / store.duration * 100 : 0}%` } as React.CSSProperties} />}
    </div>
    {!collapsed && !compact && <details className="gcc-player-options"><summary>Playback options</summary>
      <div className="gcc-player-extras"><button onClick={store.toggleShuffle} aria-label="Shuffle" aria-pressed={store.shuffle} disabled={!track}><Shuffle size={16} /></button>
        <button onClick={store.cycleRepeat} aria-label={`Repeat: ${store.repeat}`} aria-pressed={store.repeat !== 'off'} disabled={!track}>{store.repeat === 'one' ? <Repeat1 size={16} /> : <Repeat size={16} />}</button>
        <button onClick={store.toggleMute} aria-label={store.muted ? 'Unmute' : 'Mute'}>{store.muted ? <VolumeX size={15} /> : <Volume2 size={15} />}</button><input type="range" min={0} max={1} step={0.02} value={store.volume} onChange={e => store.setVolume(Number(e.target.value))} aria-label="Volume" />
        {onQueue && <button onClick={onQueue}>Queue ({store.queue.length})</button>}</div>
    </details>}
    {expanded && <div className="gcc-music-expanded-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setExpanded(false); }}>
      <section role="dialog" aria-modal="true" aria-label="Now playing" className={`gcc-music-expanded ${fullWindow ? 'is-full-window' : ''}`}
        style={{ '--art-color': artColor ?? '#40202c' } as React.CSSProperties}>
        <div className="gcc-music-expanded-actions">
          <button onClick={() => setFullWindow(v => !v)} aria-label={fullWindow ? 'Compact player' : 'Fill window'}><Maximize2 size={18} /></button>
          <button autoFocus onClick={() => setExpanded(false)} aria-label="Close expanded player"><X size={20} /></button>
        </div>
        <div className="gcc-music-expanded-main">
          <Artwork key={`expanded:${track?.id}:${store.coverUrl}`} url={store.coverUrl} loading={store.coverLoading} onColor={setArtColor} />
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-widest text-neutral-400">Now playing</p>
            <h2 className="mt-2 break-words text-2xl font-bold text-white">{track?.title ?? 'Nothing playing'}</h2>
            <p className="text-sm text-neutral-300">{track?.artist ?? 'Select a track in your library'}</p>
            <input className="mt-4 w-full" type="range" min={0} max={store.duration || 1} step={0.5}
              value={progress} disabled={!track || !store.duration} onChange={e => store.seek(Number(e.target.value))} aria-label="Seek" />
            <div className="flex justify-between text-xs text-neutral-400"><span>{timeLabel(progress)}</span><span>{timeLabel(store.duration)}</span></div>
            <div className="mt-4 flex items-center gap-3">
              <button onClick={store.prev} disabled={!track} aria-label="Previous track"><SkipBack size={20} /></button>
              <button className="gcc-player-play" onClick={store.togglePlay} disabled={!track} aria-label={store.isPlaying ? 'Pause' : 'Play'}>{store.isPlaying ? <Pause size={20} /> : <Play size={20} />}</button>
              <button onClick={store.next} disabled={!track} aria-label="Next track"><SkipForward size={20} /></button>
              <button onClick={store.toggleMute} aria-label={store.muted ? 'Unmute' : 'Mute'}>{store.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}</button><input aria-label="Volume" type="range" min={0} max={1} step={0.02} value={store.volume} onChange={e => store.setVolume(Number(e.target.value))} />
            </div>
          </div>
        </div>
        <div className="mt-5 max-h-48 overflow-y-auto border-t border-white/10 pt-3">
          <h3 className="mb-2 text-sm font-semibold">Queue</h3>
          {store.queue.map((item, index) => <button key={`${item.provider}:${item.id}:${index}`}
            onClick={() => store.playTrack(item, store.queue)} className={`block w-full truncate rounded-lg px-2 py-1.5 text-left text-sm ${index === store.currentIndex ? 'bg-red-500/20 text-white' : 'text-neutral-300'}`}>
            {item.title} · {item.artist}
          </button>)}
        </div>
      </section>
    </div>}
  </div>;
}
