import React, { useState } from 'react';
import {
  Activity,
  Bell,
  Compass,
  Cpu,
  Download,
  Gauge,
  Headphones,
  Layers,
  LogIn,
  MemoryStick,
  Mic,
  Play,
  Radio,
  ShieldCheck,
  Thermometer,
  Users,
  Video,
  Volume2,
} from 'lucide-react';
import {
  SAMPLE_DOWNLOADS,
  SAMPLE_FRIENDS,
  SAMPLE_GROUP_CHAT,
  SAMPLE_NOTIFICATIONS,
  SAMPLE_PLATFORMS,
  type SampleGame,
} from '../data/mockData';
import { GccLogo, GlassSurface } from './Glass';

export const LibraryView: React.FC<{
  games: SampleGame[];
  selected: SampleGame;
  search: string;
  onSelect: (g: SampleGame) => void;
  onOpenDetails: (g: SampleGame) => void;
}> = ({ games, selected, search, onSelect, onOpenDetails }) => {
  const [store, setStore] = useState('All');
  const shown = games.filter((g) => {
    if (store !== 'All' && g.storefront !== store) return false;
    if (search.trim()) return g.title.toLowerCase().includes(search.toLowerCase());
    return true;
  });

  return (
    <div className="lg-fade-in space-y-3.5 pb-4">
      <GlassSurface className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--lg-text)]">Library</h1>
          <p className="text-xs text-[var(--lg-muted)]">Glass filters &amp; unified storefront grid · Sample data</p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['All', 'Steam', 'Epic', 'Heroic', 'GOG'].map((s) => (
            <button key={s} type="button" onClick={() => setStore(s)} className={`lg-btn px-3 py-1.5 text-xs font-medium ${store === s ? 'lg-btn-accent' : 'lg-btn-ghost'}`}>
              {s}
            </button>
          ))}
        </div>
      </GlassSurface>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((g) => (
          <GlassSurface
            key={g.id}
            onClick={() => onSelect(g)}
            className={`lg-card-lift cursor-pointer overflow-hidden p-0 ${selected.id === g.id ? 'ring-1 ring-[var(--lg-accent)]' : ''}`}
          >
            <div className="relative h-36 overflow-hidden">
              <img src={g.artwork} alt={g.title} className="h-full w-full object-cover" style={{ filter: g.artFilter }} />
              <span className="absolute left-3 top-3 rounded-full bg-black/55 px-2.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-md">
                {g.storefront}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className={`${g.fontClass} truncate text-base font-bold text-[var(--lg-text)]`}>{g.title}</p>
                <p className="text-[11px] text-[var(--lg-muted)]">{g.genre} · {g.hours.toFixed(0)}h</p>
              </div>
              <button type="button" onClick={(e) => { e.stopPropagation(); onOpenDetails(g); }} className="lg-btn lg-btn-ghost px-3 py-1.5 text-[11px]">
                Details
              </button>
            </div>
          </GlassSurface>
        ))}
      </div>
    </div>
  );
};

export const DiscoverView: React.FC<{ games: SampleGame[]; onOpenDetails: (g: SampleGame) => void }> = ({ games, onOpenDetails }) => (
  <div className="lg-fade-in space-y-3.5 pb-4">
    <GlassSurface className="p-5">
      <h1 className="flex items-center gap-2 text-xl font-bold text-[var(--lg-text)]"><Compass size={20} className="text-[var(--lg-accent)]" /> Discover</h1>
      <p className="mt-1 text-xs text-[var(--lg-muted)]">Translucent category &amp; recommendation panels · Planned GCC feature</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {['Soulslike', 'Cyberpunk', 'Open World', 'Racing', 'Tactical FPS'].map((c) => (
          <span key={c} className="rounded-full border border-white/15 bg-black/25 px-3 py-1 text-xs text-[var(--lg-text)]">{c}</span>
        ))}
      </div>
    </GlassSurface>
    <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
      {games.slice(0, 4).map((g) => (
        <GlassSurface key={g.id} className="flex items-center justify-between gap-4 p-4">
          <div>
            <p className={`${g.fontClass} text-lg font-bold text-[var(--lg-text)]`}>{g.title}</p>
            <p className="mt-1 text-xs text-[var(--lg-muted)]">{g.description}</p>
          </div>
          <button type="button" onClick={() => onOpenDetails(g)} className="lg-btn lg-btn-accent shrink-0 px-3.5 py-2 text-xs font-semibold">Inspect</button>
        </GlassSurface>
      ))}
    </div>
  </div>
);

export const SocialView: React.FC<{ onAction: (m: string) => void }> = ({ onAction }) => (
  <div className="lg-fade-in grid grid-cols-1 gap-3.5 pb-4 lg:grid-cols-3">
    <GlassSurface className="space-y-2.5 p-5">
      <h2 className="flex items-center gap-2 text-sm font-bold text-[var(--lg-text)]"><Users size={16} className="text-[var(--lg-accent)]" /> Friends</h2>
      {SAMPLE_FRIENDS.map((f) => (
        <div key={f.id} className="flex items-center justify-between rounded-2xl bg-black/25 px-3 py-2 text-xs">
          <span className="font-medium text-[var(--lg-text)]">{f.name}</span>
          <span className="text-[11px] text-[var(--lg-muted)]">{f.game}</span>
        </div>
      ))}
    </GlassSurface>
    <GlassSurface className="space-y-2.5 p-5 lg:col-span-2">
      <h2 className="text-sm font-bold text-[var(--lg-text)]">#squad-chat (Simulated)</h2>
      <div className="space-y-2">
        {SAMPLE_GROUP_CHAT.map((m) => (
          <div key={m.id} className="rounded-2xl bg-black/25 p-3 text-xs">
            <span className="font-semibold text-[var(--lg-text)]">{m.author}</span>
            <span className="ml-2 text-[10px] text-[var(--lg-muted)]">{m.time}</span>
            <p className="mt-1 text-[var(--lg-text)]/90">{m.text}</p>
          </div>
        ))}
      </div>
      <button type="button" onClick={() => onAction('Voice room invite sent (simulated).')} className="lg-btn lg-btn-accent px-4 py-2 text-xs font-semibold">
        Start Voice Room
      </button>
    </GlassSurface>
  </div>
);

export const PlatformsView: React.FC = () => (
  <div className="lg-fade-in grid grid-cols-1 gap-3.5 pb-4 md:grid-cols-2">
    {SAMPLE_PLATFORMS.map((p) => (
      <GlassSurface key={p.id} className="flex flex-col justify-between gap-3 p-5">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--lg-text)]"><Layers size={16} className="text-[var(--lg-accent)]" /> {p.name}</h2>
          <span className="rounded-full bg-[var(--lg-accent-soft)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--lg-accent-2)]">{p.status}</span>
        </div>
        <p className="text-xs text-[var(--lg-muted)]">{p.note}</p>
        <p className="text-[11px] text-[var(--lg-text)]/80">{p.count}</p>
      </GlassSurface>
    ))}
  </div>
);

export const PerformanceView: React.FC = () => {
  const cards = [
    { label: 'Average FPS', value: '138.4', unit: 'fps', icon: Gauge },
    { label: '1% Low', value: '96.2', unit: 'fps', icon: Activity },
    { label: 'CPU Load', value: '34', unit: '%', icon: Cpu },
    { label: 'GPU Temp', value: '63', unit: '°C', icon: Thermometer },
    { label: 'RAM Used', value: '9.4', unit: '/ 16 GB', icon: MemoryStick },
    { label: 'VRAM Used', value: '5.1', unit: '/ 8 GB', icon: Cpu },
  ];
  const bars = [26, 30, 22, 28, 35, 24, 21, 29, 25, 20, 27, 31, 23, 25, 22, 24, 29, 21];

  return (
    <div className="lg-fade-in space-y-3.5 pb-4">
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-3">
        {cards.map(({ label, value, unit, icon: Icon }) => (
          <GlassSurface key={label} className="p-4">
            <p className="flex items-center gap-1.5 text-[11px] text-[var(--lg-muted)]"><Icon size={13} className="text-[var(--lg-accent)]" /> {label}</p>
            <p className="mt-2 font-mono text-2xl font-bold text-[var(--lg-text)] tabular-nums">{value} <span className="font-sans text-xs font-normal text-[var(--lg-muted)]">{unit}</span></p>
          </GlassSurface>
        ))}
      </div>
      <GlassSurface className="p-5">
        <div className="mb-3 flex justify-between text-xs"><span className="font-semibold">Frametime Stability (Sample)</span><span className="font-mono text-[var(--lg-muted)]">7.2 ms avg</span></div>
        <div className="flex h-28 items-end gap-1.5">
          {bars.map((h, i) => (
            <div key={i} className="flex-1 rounded-t-md" style={{ height: `${h * 2.2}%`, backgroundColor: 'var(--lg-accent)', opacity: 0.45 + (i % 3) * 0.18 }} />
          ))}
        </div>
      </GlassSurface>
    </div>
  );
};

export const StreamingView: React.FC<{ onAction: (m: string) => void }> = ({ onAction }) => (
  <div className="lg-fade-in grid grid-cols-1 gap-3.5 pb-4 md:grid-cols-2">
    <GlassSurface className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 text-base font-bold text-[var(--lg-text)]"><Video size={17} className="text-[var(--lg-accent)]" /> Built-in Recorder</h2>
      <p className="text-xs text-[var(--lg-muted)]">1080p60 · High · 12,000 kbps · Sample control panel</p>
      <button type="button" onClick={() => onAction('Simulated recording started.')} className="lg-btn lg-btn-accent px-4 py-2 text-xs font-semibold">Start Recording</button>
    </GlassSurface>
    <GlassSurface className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 text-base font-bold text-[var(--lg-text)]"><Radio size={17} className="text-[var(--lg-accent)]" /> OBS Studio (v5)</h2>
      <p className="text-xs text-[var(--lg-muted)]">Local loopback 127.0.0.1:4455 · OS Keychain password</p>
      <button type="button" onClick={() => onAction('Simulated OBS connection requested.')} className="lg-btn lg-btn-ghost px-4 py-2 text-xs font-semibold">Connect OBS</button>
    </GlassSurface>
  </div>
);

export const AudioView: React.FC = () => (
  <div className="lg-fade-in grid grid-cols-1 gap-3.5 pb-4 md:grid-cols-2">
    <GlassSurface className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 text-base font-bold text-[var(--lg-text)]"><Mic size={16} className="text-[var(--lg-accent)]" /> Microphone Meter</h2>
      <div className="h-3 overflow-hidden rounded-full bg-white/15"><div className="h-full w-3/5 rounded-full bg-[var(--lg-accent)]" /></div>
      <p className="text-xs text-[var(--lg-muted)]">Intel SST Digital Microphones · Noise suppression active (sample)</p>
    </GlassSurface>
    <GlassSurface className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 text-base font-bold text-[var(--lg-text)]"><Volume2 size={16} className="text-[var(--lg-accent)]" /> Output Routing</h2>
      <p className="text-xs text-[var(--lg-muted)]">Realtek Audio Speakers · Music Player &amp; Voice Studio ready</p>
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--lg-accent-soft)] px-2.5 py-1 text-[11px] font-medium text-[var(--lg-accent-2)]">
        <Headphones size={12} /> 48 kHz Stereo
      </span>
    </GlassSurface>
  </div>
);

export const DownloadsView: React.FC = () => (
  <div className="lg-fade-in space-y-3 pb-4">
    {SAMPLE_DOWNLOADS.map((d) => (
      <GlassSurface key={d.id} className="space-y-2.5 p-5">
        <div className="flex items-center justify-between text-sm">
          <span className="flex items-center gap-2 font-semibold text-[var(--lg-text)]"><Download size={15} className="text-[var(--lg-accent)]" /> {d.title}</span>
          <span className="font-mono text-xs text-[var(--lg-accent-2)]">{d.speed} · {d.size}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-white/15"><div className="h-full rounded-full bg-[var(--lg-accent)]" style={{ width: `${d.progress}%` }} /></div>
      </GlassSurface>
    ))}
  </div>
);

export const CompatibilityView: React.FC<{ games: SampleGame[] }> = ({ games }) => (
  <GlassSurface className="lg-fade-in overflow-x-auto p-5">
    <h1 className="mb-3 flex items-center gap-2 text-lg font-bold text-[var(--lg-text)]"><ShieldCheck size={18} className="text-[var(--lg-accent)]" /> Compatibility</h1>
    <table className="w-full min-w-[600px] text-left text-xs">
      <thead className="border-b border-white/10 text-[10px] uppercase tracking-wider text-[var(--lg-muted)]">
        <tr><th className="py-2">Game</th><th className="py-2">Windows 11</th><th className="py-2">Bazzite</th><th className="py-2">Anti-Cheat</th></tr>
      </thead>
      <tbody className="divide-y divide-white/10">
        {games.map((g) => (
          <tr key={g.id}><td className="py-2.5 font-medium text-[var(--lg-text)]">{g.title}</td><td className="py-2.5">{g.windows}</td><td className="py-2.5 text-[var(--lg-accent-2)]">{g.bazzite}</td><td className="py-2.5 text-[var(--lg-muted)]">{g.antiCheat}</td></tr>
        ))}
      </tbody>
    </table>
  </GlassSurface>
);

export const NotificationsView: React.FC = () => (
  <div className="lg-fade-in space-y-3 pb-4">
    {SAMPLE_NOTIFICATIONS.map((n) => (
      <GlassSurface key={n.id} className="flex items-start justify-between gap-4 p-4">
        <div className="flex items-start gap-3">
          <Bell size={16} className="mt-0.5 text-[var(--lg-accent)]" />
          <div>
            <p className="text-sm font-semibold text-[var(--lg-text)]">{n.title}</p>
            <p className="text-xs text-[var(--lg-muted)]">{n.detail}</p>
          </div>
        </div>
        <span className="text-[11px] text-[var(--lg-muted)]">{n.time}</span>
      </GlassSurface>
    ))}
  </div>
);

export const LoginView: React.FC<{ onAction: (m: string) => void }> = ({ onAction }) => (
  <div className="lg-fade-in flex min-h-[68vh] items-center justify-center p-4">
    <GlassSurface panel className="w-full max-w-sm space-y-4 p-7 text-center">
      <div className="mx-auto flex justify-center"><GccLogo size={46} /></div>
      <h1 className="text-xl font-bold text-[var(--lg-text)]">Sign in to GCC</h1>
      <p className="text-xs text-[var(--lg-muted)]">Centered Liquid Glass authentication panel · Offline gaming always stays available.</p>
      <input type="email" placeholder="you@example.com" className="lg-input w-full px-3.5 py-2.5 text-xs" />
      <input type="password" placeholder="Password" className="lg-input w-full px-3.5 py-2.5 text-xs" />
      <button type="button" onClick={() => onAction('Simulated sign-in — no real auth request sent.')} className="lg-btn lg-btn-accent inline-flex w-full items-center justify-center gap-2 py-2.5 text-xs font-semibold">
        <LogIn size={14} /> Continue (Simulated)
      </button>
    </GlassSurface>
  </div>
);

export const GameDetailsView: React.FC<{ game: SampleGame; onBack: () => void; onLaunch: (g: SampleGame) => void }> = ({ game, onBack, onLaunch }) => (
  <div className="lg-fade-in space-y-3.5 pb-4">
    <GlassSurface panel className="relative overflow-hidden p-7">
      <div className="pointer-events-none absolute inset-0 bg-cover bg-center opacity-50" style={{ backgroundImage: `url(${game.artwork})`, filter: game.artFilter }} />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/25" />
      <div className="relative z-10 space-y-3">
        <button type="button" onClick={onBack} className="lg-btn lg-btn-ghost px-3 py-1 text-xs">← Back</button>
        <h1 className={`${game.fontClass} text-4xl font-bold text-white`}>{game.title}</h1>
        <p className="max-w-xl text-sm text-white/80">{game.description}</p>
        <div className="flex flex-wrap gap-2 pt-2">
          <button type="button" onClick={() => onLaunch(game)} className="lg-btn lg-btn-accent inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold">
            <Play size={14} fill="currentColor" /> {game.installed ? 'Launch Game' : 'Install Game'}
          </button>
        </div>
      </div>
    </GlassSurface>
    <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
      {[
        ['Storefront', game.storefront],
        ['Playtime', `${game.hours.toFixed(1)}h`],
        ['Windows', game.windows],
        ['Bazzite', game.bazzite],
      ].map(([k, v]) => (
        <GlassSurface key={k} className="p-4">
          <p className="text-[11px] text-[var(--lg-muted)]">{k}</p>
          <p className="mt-1 text-sm font-bold text-[var(--lg-text)]">{v}</p>
        </GlassSurface>
      ))}
    </div>
  </div>
);
