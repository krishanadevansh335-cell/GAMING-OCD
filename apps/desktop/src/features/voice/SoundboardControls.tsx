import { useEffect, useRef, useState } from 'react';
import { fileBase64, soundboardService, type Sound } from './soundboardService';
import { useSoundboardPlayback } from './useSoundboardPlayback';

function HornIcon() {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="m3 21 5-14 10 10-15 4Z M6 14l5 5 M8 9l8 9 M15 4l-1 5 M20 6l-4 5 M22 12l-5 1 M19 2l1 2" />
    <path d="m10 3 1 2 M22 17l-2 1" />
  </svg>;
}

interface PendingFile { id: number; file: File; name: string; emoji: string; category: string; status: string; done: boolean }
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

export function SoundboardControls({ room, playback }: {
  room?: string; playback: ReturnType<typeof useSoundboardPlayback>;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [tab, setTab] = useState<'all' | 'favorites' | 'recent'>('all');
  const [sounds, setSounds] = useState<Sound[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [offset, setOffset] = useState(0);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [editing, setEditing] = useState<Sound | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);

  useEffect(() => {
    setOpen(false); setSounds([]); setFiles([]); setEditing(null); setError(''); setOffset(0);
  }, [room]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !anchor.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape, true); };
  }, [open]);
  useEffect(() => {
    if (!open || !room) return;
    let alive = true;
    setLoading(true);
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams({ q: search, offset: String(offset),
        favorite: String(tab === 'favorites'), recent: String(tab === 'recent') });
      if (category) query.set('category', category);
      void soundboardService.list(room, query).then(page => {
        if (!alive) return;
        setSounds(page.sounds); setCategories(page.categories); setMore(page.sounds.length === 25);
      }).catch(e => { if (alive) { setError(errorText(e)); setSounds([]); } })
        .finally(() => { if (alive) setLoading(false); });
    }, 180);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [open, room, search, category, tab, offset, revision]);
  const refresh = () => { setOffset(0); setRevision(n => n + 1); };
  const action = async (fn: () => Promise<unknown>, reload = true) => {
    setError('');
    try { await fn(); if (reload) refresh(); } catch (e) { setError(errorText(e)); }
  };
  const patchFile = (id: number, patch: Partial<PendingFile>) =>
    setFiles(current => current.map(f => f.id === id ? { ...f, ...patch } : f));
  const addFiles = (selected: FileList | null) => {
    if (!selected) return;
    const additions = Array.from(selected).map(file => {
      const invalid = !/\.(mp3|wav|ogg)$/i.test(file.name) ? 'Use MP3, WAV or OGG.' :
        file.size > 500000 ? 'File exceeds 500 KB.' : file.size === 0 ? 'Empty file.' : '';
      return { id: ++nextId.current, file, name: file.name.replace(/\.[^.]+$/, '').slice(0, 64),
        emoji: '🔊', category: 'General', status: invalid, done: Boolean(invalid) };
    });
    setFiles(current => [...current, ...additions]);
  };
  const upload = async () => {
    if (!room || uploading) return;
    setUploading(true); setError('');
    for (const f of files.filter(f => !f.done)) {
      try {
        patchFile(f.id, { status: 'Reading…' });
        const data = await fileBase64(f.file);
        patchFile(f.id, { status: 'Uploading and validating…' });
        await soundboardService.upload(room, { name: f.name.trim(), emoji: f.emoji.trim(), category: f.category.trim(), data });
        patchFile(f.id, { status: 'Saved', done: true });
      } catch (e) { patchFile(f.id, { status: errorText(e), done: true }); }
    }
    setUploading(false); refresh();
  };
  if (!room) return null;
  return <div className="voice-soundboard-anchor" ref={anchor}>
    <button type="button" ref={trigger} title="Soundboard" aria-label="Soundboard" aria-expanded={open}
      className={open ? 'voice-sharing-active' : ''} onClick={() => { setOpen(v => !v); setError(''); }}><HornIcon /></button>
    {open && <section className="voice-soundboard-panel" aria-label="Soundboard">
      <header><strong>Soundboard</strong><button type="button" onClick={() => setOpen(false)} aria-label="Close soundboard">×</button></header>
      <input type="search" placeholder="Search sounds" value={search} onChange={e => { setSearch(e.target.value); setOffset(0); }} />
      <div className="soundboard-filters">
        {(['all', 'favorites', 'recent'] as const).map(t => <button type="button" key={t} aria-pressed={tab === t}
          onClick={() => { setTab(t); setOffset(0); }}>{t === 'all' ? 'All' : t === 'favorites' ? 'Favorites' : 'Recent'}</button>)}
        <select aria-label="Sound category" value={category} onChange={e => { setCategory(e.target.value); setOffset(0); }}>
          <option value="">All categories</option>{categories.map(c => <option key={c}>{c}</option>)}
        </select>
      </div>
      {error && <p role="alert">{error}</p>}
      {playback.error && <p role="alert">{playback.error} <button type="button" onClick={playback.clearError}>Dismiss</button></p>}
      <div className="soundboard-library" aria-busy={loading}>
        {loading ? <p>Loading sounds…</p> : !sounds.length ? <p>No sounds found.</p> : sounds.map(sound =>
          <div className="soundboard-item" key={sound.id}>
            <button type="button" className="soundboard-play" title={'Play ' + sound.name}
              onClick={() => void action(() => soundboardService.play(room, sound.id), false)}>
              <span>{sound.emoji}</span><b>{sound.name}</b>
            </button>
            <div className="soundboard-item-actions">
              <button type="button" aria-label={'Favorite ' + sound.name} aria-pressed={sound.favorite}
                onClick={() => void action(() => soundboardService.favorite(room, sound.id, !sound.favorite))}>{sound.favorite ? '★' : '☆'}</button>
              {sound.editable && <button type="button" onClick={() => setEditing({ ...sound })}>Edit</button>}
            </div>
          </div>)}
      </div>
      <div className="soundboard-pages">
        <button type="button" disabled={!offset} onClick={() => setOffset(n => Math.max(0, n - 25))}>Previous</button>
        <span>Page {offset / 25 + 1}</span>
        <button type="button" disabled={!more || offset >= 75} onClick={() => setOffset(n => n + 25)}>Next</button>
      </div>
      {editing && <form className="soundboard-edit" onSubmit={e => {
        e.preventDefault(); const sound = editing;
        void action(async () => { await soundboardService.update(room, sound.id, sound); setEditing(null); });
      }}>
        <input required maxLength={64} aria-label="Sound name" value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} />
        <input required maxLength={16} aria-label="Emoji" value={editing.emoji} onChange={e => setEditing({ ...editing, emoji: e.target.value })} />
        <input required maxLength={32} aria-label="Category" value={editing.category} onChange={e => setEditing({ ...editing, category: e.target.value })} />
        <button>Save</button><button type="button" onClick={() => setEditing(null)}>Cancel</button>
        <button type="button" onClick={() => {
          if (window.confirm('Delete this sound for the squad?')) void action(async () => { await soundboardService.remove(room, editing.id); setEditing(null); });
        }}>Delete</button>
      </form>}
      <div className="soundboard-preferences">
        <label>Volume <input type="range" min="0" max="100" value={Math.round(playback.preferences.volume * 100)}
          onChange={e => playback.setPreferences(p => ({ ...p, volume: Number(e.target.value) / 100 }))} /></label>
        <label><input type="checkbox" checked={playback.preferences.muted}
          onChange={e => playback.setPreferences(p => ({ ...p, muted: e.target.checked }))} /> Mute soundboard</label>
      </div>
      <input hidden ref={input} type="file" multiple accept=".mp3,.wav,.ogg,audio/mpeg,audio/wav,audio/ogg"
        onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
      <button type="button" disabled={uploading} onClick={() => input.current?.click()}>Upload sounds</button>
      {files.length > 0 && <div className="soundboard-uploads">
        {files.map(f => <div key={f.id}>
          <small>{f.file.name}</small>
          {!f.done && <>
            <input aria-label="Sound name" maxLength={64} value={f.name} disabled={uploading} onChange={e => patchFile(f.id, { name: e.target.value })} />
            <input aria-label="Emoji" maxLength={16} value={f.emoji} disabled={uploading} onChange={e => patchFile(f.id, { emoji: e.target.value })} />
            <input aria-label="Category" maxLength={32} value={f.category} disabled={uploading} onChange={e => patchFile(f.id, { category: e.target.value })} />
          </>}
          <span role="status">{f.status}</span>
        </div>)}
        <button type="button" disabled={uploading || !files.some(f => !f.done)} onClick={() => void upload()}>Save uploads</button>
        <button type="button" disabled={uploading} onClick={() => setFiles([])}>Clear</button>
      </div>}
    </section>}
  </div>;
}
