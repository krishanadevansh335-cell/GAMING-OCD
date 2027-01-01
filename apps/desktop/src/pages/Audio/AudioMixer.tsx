import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { AudioLines, RefreshCw, RotateCcw, Save, Volume2, VolumeX } from 'lucide-react';
import { matchMix, snapshotMix, type MixerChannel, type MixSnapshot } from '../../services/audioMixerModel';
import { StreamingMixProfile } from './StreamingMixProfile';

const MIX_KEY = 'onyx.audioMixer.snapshot.v1';
function readSnapshot(): MixSnapshot[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(MIX_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((v): v is MixSnapshot => !!v && typeof v.name === 'string'
      && typeof v.master === 'boolean' && typeof v.muted === 'boolean' && Number.isFinite(v.volume) && v.volume >= 0 && v.volume <= 1) : [];
  } catch { return []; }
}
function ChannelStrip({ channel, onError, refresh }: { channel: MixerChannel; onError: (s: string) => void; refresh: () => void }) {
  const [level, setLevel] = useState(channel.volume);
  const [muted, setMuted] = useState(channel.muted);
  const dirty = useRef(false);
  const sequence = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    if (!dirty.current) { setLevel(channel.volume); setMuted(channel.muted); }
  }, [channel.volume, channel.muted]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  function changeVolume(value: number) {
    setLevel(value); dirty.current = true;
    const seq = ++sequence.current;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      queue.current = queue.current.catch(() => {}).then(() => invoke('mixer_set', { id: channel.id, volume: value, muted: null }))
        .catch(error => onError(String(error))).finally(() => {
          if (sequence.current === seq) { dirty.current = false; refresh(); }
        });
    }, 80);
  }
  async function toggleMute() {
    const next = !muted;
    setMuted(next);
    try { await invoke('mixer_set', { id: channel.id, volume: null, muted: next }); refresh(); }
    catch (error) { setMuted(!next); onError(String(error)); }
  }
  return <article className={'onyx-mixer-strip' + (channel.master ? ' is-master' : '')}>
    <div className="onyx-mixer-strip-head"><span className="onyx-mixer-icon"><AudioLines size={18} /></span>
      <div className="min-w-0"><h3 title={channel.name}>{channel.name}</h3>
        <p>{channel.master ? 'Default output' : channel.active ? 'Playing' : 'Idle session'}</p></div>
      <button className="gcc-audio-icon-button" aria-label={(muted ? 'Unmute ' : 'Mute ') + channel.name}
        aria-pressed={muted} onClick={() => void toggleMute()}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
    </div>
    <div className="onyx-mixer-fader">
      <input type="range" min="0" max="100" step="1" aria-label={channel.name + ' volume'}
        value={Math.round(level * 100)} onChange={e => changeVolume(Number(e.target.value) / 100)} />
      <output>{Math.round(level * 100)}%</output>
      <button className="gcc-audio-icon-button" aria-label={'Reset ' + channel.name + ' volume to 100%'} title="Reset volume to 100%"
        onClick={() => changeVolume(1)}><RotateCcw size={15} /></button>
    </div>
    {channel.peak != null && <div className="onyx-mixer-meter" role="meter" aria-label={channel.name + ' peak level'}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(channel.peak * 100)}>
      <span style={{ width: Math.max(0, Math.min(100, channel.peak * 100)) + '%' }} />
    </div>}
  </article>;
}

export function AudioMixer() {
  const [channels, setChannels] = useState<MixerChannel[]>([]);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [snapshot, setSnapshot] = useState<MixSnapshot[]>(readSnapshot);
  const [applying, setApplying] = useState(false);
  const alive = useRef(true);
  const request = useRef(0);
  const refresh = useCallback(() => {
    if (!isTauri()) { setMessage('The system mixer requires the Windows desktop app.'); return; }
    const seq = ++request.current;
    void invoke<MixerChannel[]>('mixer_list').then(data => {
      if (alive.current && seq === request.current) setChannels(data);
    }).catch(error => { if (alive.current && seq === request.current) setMessage(String(error)); });
  }, []);
  useEffect(() => {
    alive.current = true; refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => { alive.current = false; window.clearInterval(timer); };
  }, [refresh]);
  function saveMix() {
    const next = snapshotMix(channels);
    try { localStorage.setItem(MIX_KEY, JSON.stringify(next)); setSnapshot(next); setMessage('Mix snapshot saved on this device.'); }
    catch { setMessage('Could not save the mix snapshot.'); }
  }
  async function restoreMix() {
    setApplying(true);
    const matches = matchMix(snapshot, channels);
    const results = await Promise.allSettled(matches.map(c => invoke('mixer_set', c)));
    const failed = results.filter(r => r.status === 'rejected').length;
    setMessage('Restored ' + (matches.length - failed) + ' channels. ' + (snapshot.length - matches.length) + ' unavailable, ' + failed + ' failed.');
    setApplying(false); refresh();
  }
  const master = channels.find(c => c.master);
  const apps = channels.filter(c => !c.master && c.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a,b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  return <section className="onyx-mixer">
    <div className="onyx-mixer-header"><div><p className="gcc-audio-section-kicker">SYSTEM AUDIO</p>
      <h2>Audio mixer</h2><p>Control Windows playback sessions on the default multimedia output.</p></div>
      <button className="gcc-btn" onClick={() => { setMessage(''); refresh(); }}><RefreshCw size={15} /> Refresh</button></div>
    {message && <p role="status" className="gcc-audio-message">{message}</p>}
    {master && <section><h3 className="onyx-mixer-label">Master output</h3>
      <ChannelStrip key={master.id} channel={master} onError={setMessage} refresh={refresh} /></section>}
    <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="onyx-mixer-label">Application sessions</h3>
      <input className="gcc-control" aria-label="Filter audio sessions" placeholder="Filter sessions…" value={search} onChange={e => setSearch(e.target.value)} />
    </div>
      <div className="onyx-mixer-grid">{apps.map(c => <ChannelStrip key={c.id} channel={c} onError={setMessage} refresh={refresh} />)}</div>
      {!apps.length && <p className="text-sm opacity-75">{search ? 'No matching sessions.' : 'Play audio in an application to see its session here.'}</p>}
    </section>
    <section className="onyx-mixer-snapshot"><div><h3 className="onyx-mixer-label">Mix snapshot</h3>
      <p>Save current levels and mute states. Restore matches uniquely named sessions that are still available.</p></div>
      <div className="flex flex-wrap gap-2"><button className="gcc-btn" disabled={!channels.length} onClick={saveMix}><Save size={15} /> Save</button>
        <button className="gcc-btn" disabled={!snapshot.length || !channels.length || applying} onClick={() => void restoreMix()}><RotateCcw size={15} /> Restore</button></div>
    </section>
    <StreamingMixProfile channels={channels} refresh={refresh} notify={setMessage} />
  </section>;
}
