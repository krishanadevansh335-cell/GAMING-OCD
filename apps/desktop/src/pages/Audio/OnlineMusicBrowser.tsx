import React, { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { Compass, Disc3, KeyRound, Play, Radio, RefreshCw, Search, Trash2 } from 'lucide-react';
import { musicService, type MusicTrack } from '../../services/musicService';
import { useMusicStore } from '../../stores/useMusicStore';

const RADIO_GENRES = [
  { id: 'phonk', label: 'Phonk' },
  { id: 'lofi', label: 'Lo-Fi' },
  { id: 'synthwave', label: 'Synthwave' },
  { id: 'bollywood', label: 'Bollywood' },
  { id: 'hiphop', label: 'Hip-Hop' },
  { id: 'electronic', label: 'Electronic' },
  { id: 'gaming', label: 'Gaming' },
  { id: 'ambient', label: 'Ambient' },
];

function fmtDuration(ms: number | null) {
  if (!ms || ms <= 0) return 'LIVE';
  const totalSec = Math.floor(ms / 1000);
  return `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, '0')}`;
}

export const OnlineMusicBrowser: React.FC = () => {
  const playTrack = useMusicStore(s => s.playTrack);
  const [mode, setMode] = useState<'discover' | 'radio' | 'connect'>('discover');
  const [discoverSource, setDiscoverSource] = useState<'audius' | 'jamendo'>('audius');
  const [radioGenre, setRadioGenre] = useState('phonk');
  const [query, setQuery] = useState('');
  const [tracks, setTracks] = useState<MusicTrack[]>([]);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [hasJamendoKey, setHasJamendoKey] = useState(false);
  const [jamendoDraft, setJamendoDraft] = useState('');

  useEffect(() => {
    if (!isTauri()) return;
    void musicService.getJamendoConfig().then(c => setHasJamendoKey(c.has_client_id)).catch(() => {});
  }, []);

  async function loadDiscover(q = query, source = discoverSource) {
    if (!isTauri()) return;
    setLoading(true);
    setMessage('');
    try {
      const res = q.trim()
        ? await musicService.onlineSearch(source, q.trim(), 18)
        : await musicService.onlineTrending(source, undefined, 18);
      setTracks(res.tracks);
      if (res.message) setMessage(res.message);
    } catch (err) {
      setTracks([]);
      setMessage(String(err));
    } finally {
      setLoading(false);
    }
  }

  async function loadRadio(tag = radioGenre, q = '') {
    if (!isTauri()) return;
    setLoading(true);
    setMessage('');
    try {
      const res = q.trim()
        ? await musicService.onlineSearch('radio', q.trim(), 18)
        : await musicService.onlineTrending('radio', tag, 18);
      setTracks(res.tracks);
      if (res.message) setMessage(res.message);
    } catch (err) {
      setTracks([]);
      setMessage(String(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!isTauri()) return;
    if (mode === 'discover') void loadDiscover('', discoverSource);
    if (mode === 'radio') void loadRadio(radioGenre, '');
  }, [mode, discoverSource, radioGenre]);

  async function saveJamendo(e: React.FormEvent) {
    e.preventDefault();
    if (!jamendoDraft.trim()) return;
    setMessage('');
    try {
      const cfg = await musicService.saveJamendoKey(jamendoDraft.trim());
      setHasJamendoKey(cfg.has_client_id);
      setJamendoDraft('');
      setMessage('Jamendo client_id saved securely in OS credential storage.');
    } catch (err) {
      setMessage(String(err));
    }
  }

  async function clearJamendo() {
    const cfg = await musicService.clearJamendoKey();
    setHasJamendoKey(cfg.has_client_id);
    setMessage('Jamendo client_id removed from OS credential storage.');
  }

  return (
    <section className="gcc-card space-y-4" aria-label="Online music catalog">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={`gcc-btn ${mode === 'discover' ? 'gcc-btn-primary' : ''}`}
            onClick={() => setMode('discover')}
          >
            <Compass size={14} /> Discover
          </button>
          <button
            type="button"
            className={`gcc-btn ${mode === 'radio' ? 'gcc-btn-primary' : ''}`}
            onClick={() => setMode('radio')}
          >
            <Radio size={14} /> Radio
          </button>
          <button
            type="button"
            className={`gcc-btn ${mode === 'connect' ? 'gcc-btn-primary' : ''}`}
            onClick={() => setMode('connect')}
          >
            <KeyRound size={14} /> Connect Music
          </button>
        </div>

        {mode !== 'connect' && (
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={e => {
              e.preventDefault();
              if (mode === 'discover') void loadDiscover(query, discoverSource);
              else void loadRadio(radioGenre, query);
            }}
          >
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 opacity-60" />
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={mode === 'discover' ? 'Search online tracks…' : 'Search radio stations…'}
                className="gcc-control pl-9 text-xs"
              />
            </div>
            <button type="submit" disabled={loading || !isTauri()} className="gcc-btn text-xs">
              {loading ? <RefreshCw size={13} className="animate-spin" /> : 'Search'}
            </button>
          </form>
        )}
      </div>

      {mode === 'discover' && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setDiscoverSource('audius')}
            className={`gcc-pill ${discoverSource === 'audius' ? 'gcc-pill-emerald' : ''}`}
          >
            Audius · Free, no key required
          </button>
          <button
            type="button"
            onClick={() => setDiscoverSource('jamendo')}
            className={`gcc-pill ${discoverSource === 'jamendo' ? 'gcc-pill-emerald' : ''}`}
          >
            Jamendo · {hasJamendoKey ? 'Key configured' : 'Optional key'}
          </button>
        </div>
      )}

      {mode === 'radio' && (
        <div className="flex flex-wrap gap-2">
          {RADIO_GENRES.map(g => (
            <button
              key={g.id}
              type="button"
              onClick={() => { setQuery(''); setRadioGenre(g.id); }}
              className={`gcc-pill ${radioGenre === g.id ? 'gcc-pill-crimson' : ''}`}
            >
              {g.label}
            </button>
          ))}
        </div>
      )}

      {mode === 'connect' && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="gcc-card-subtle space-y-2.5 p-4">
            <h4 className="flex items-center gap-2 text-sm font-bold"><KeyRound size={15} /> Jamendo API (Optional)</h4>
            <p className="text-xs">Search & stream independent music from Jamendo. Key is stored securely in your OS keyring.</p>
            <form onSubmit={e => void saveJamendo(e)} className="flex flex-wrap gap-2">
              <input
                type="password"
                value={jamendoDraft}
                onChange={e => setJamendoDraft(e.target.value)}
                placeholder={hasJamendoKey ? '•••••••• (replace key)' : 'Enter Jamendo client_id'}
                className="gcc-control min-w-[180px] flex-1 text-xs"
              />
              <button type="submit" className="gcc-btn gcc-btn-primary text-xs">Save</button>
              {hasJamendoKey && (
                <button type="button" onClick={() => void clearJamendo()} className="gcc-btn text-xs" aria-label="Remove Jamendo key">
                  <Trash2 size={13} />
                </button>
              )}
            </form>
          </div>
          <div className="gcc-card-subtle space-y-2 p-4">
            <h4 className="flex items-center gap-2 text-sm font-bold"><Disc3 size={15} /> Provider Availability</h4>
            <ul className="space-y-1.5 text-xs">
              <li><strong>Audius</strong> — Direct playback · Ready (no login)</li>
              <li><strong>Radio Browser</strong> — Live radio · Ready (no login)</li>
              <li><strong>Navidrome</strong> — Self-hosted · Ready (below)</li>
              <li><strong>Spotify / Apple Music / SoundCloud</strong> — Planned (requires official OAuth / Web Playback SDK)</li>
              <li><strong>YouTube Music</strong> — Planned (external playback control only)</li>
            </ul>
          </div>
        </div>
      )}

      {message && <p role="status" className="text-xs font-medium">{message}</p>}

      {!isTauri() && mode !== 'connect' && (
        <p className="text-xs">Online music streaming runs in the ONYX desktop app.</p>
      )}

      {mode !== 'connect' && tracks.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {tracks.map(track => (
            <button
              key={`${track.provider}:${track.id}`}
              type="button"
              onClick={() => playTrack(track, tracks)}
              className="gcc-card-subtle flex items-center gap-3 p-2.5 text-left transition hover:scale-[1.01]"
            >
              <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl bg-black/25">
                {track.artwork_url ? (
                  <img src={track.artwork_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  <Disc3 size={18} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <strong className="block truncate text-xs font-bold">{track.title}</strong>
                <small className="block truncate text-[11px]">{track.artist}</small>
              </div>
              <span className="gcc-pill shrink-0 text-[10px]">
                <Play size={10} fill="currentColor" /> {fmtDuration(track.duration_ms)}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
};
