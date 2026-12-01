import React, { useEffect, useState } from 'react';
import { Mic, Volume2, Radio, Play, RefreshCw, ShieldCheck } from 'lucide-react';
import { tauriBridge } from '../../services/tauriBridge';
import { AudioDeviceInfo, MumbleStatus } from '../../types/game';

export const AudioPage: React.FC = () => {
  const [mumble, setMumble] = useState<MumbleStatus>({ installed: false, running: false });
  const [devices, setDevices] = useState<AudioDeviceInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    setError(null);
    const [m, d] = await Promise.all([
      tauriBridge.getMumbleStatus(),
      tauriBridge.listAudioDevices(),
    ]);
    setMumble(m);
    setDevices(d);
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleLaunchMumble = async () => {
    setError(null);
    try {
      await tauriBridge.launchMumble();
      setTimeout(refresh, 800);
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <div className="p-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-white">Audio &amp; Voice Companion</h2>
          <p className="text-sm text-neutral-400">
            Windows Core Audio endpoints and Mumble VoIP companion status
          </p>
        </div>
        <button
          onClick={refresh}
          className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-neutral-900 border border-neutral-800 hover:border-neutral-700 text-xs text-neutral-200 transition"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-rose-950/50 border border-rose-800/60 text-rose-300 text-xs">
          {error}
        </div>
      )}

      {/* Mumble Companion Card */}
      <div className="p-6 rounded-xl border border-neutral-800 bg-neutral-900/40 flex items-center justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <Radio className="w-5 h-5 text-cyan-400" />
            <h3 className="font-bold text-neutral-100">Mumble Voice Companion</h3>
            <span
              className={`text-[11px] px-2 py-0.5 rounded-full border ${
                mumble.running
                  ? 'bg-emerald-950/60 border-emerald-800/50 text-emerald-400'
                  : mumble.installed
                  ? 'bg-neutral-800 border-neutral-700 text-neutral-300'
                  : 'bg-neutral-900 border-neutral-800 text-neutral-500'
              }`}
            >
              {mumble.running ? 'Running' : mumble.installed ? 'Installed (Idle)' : 'Not Detected'}
            </span>
          </div>
          <p className="text-xs text-neutral-400 flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <code>mumble.exe</code> is protected in <code>keep_running</code> so Game Mode never interrupts voice calls.
          </p>
        </div>

        <button
          onClick={handleLaunchMumble}
          disabled={mumble.running}
          className="flex items-center gap-2 px-4 py-2 bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed text-neutral-950 text-xs font-bold rounded-lg transition"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          {mumble.running ? 'Active' : 'Launch Mumble'}
        </button>
      </div>

      {/* Windows Audio Endpoints */}
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-6 space-y-4">
        <h3 className="font-bold text-neutral-100 text-sm">Active Windows Audio Endpoints</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {devices.map((dev) => (
            <div
              key={dev.id || dev.name}
              className="p-3.5 rounded-lg bg-neutral-950 border border-neutral-800 flex items-center justify-between"
            >
              <div className="flex items-center gap-3 min-w-0">
                {dev.flow === 'Capture' ? (
                  <Mic className="w-4 h-4 text-purple-400 shrink-0" />
                ) : (
                  <Volume2 className="w-4 h-4 text-cyan-400 shrink-0" />
                )}
                <div className="truncate">
                  <div className="text-xs font-semibold text-neutral-200 truncate">{dev.name}</div>
                  <div className="text-[11px] text-neutral-500">{dev.flow}</div>
                </div>
              </div>
              <span className="text-[11px] text-emerald-400 font-medium">{dev.status}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
