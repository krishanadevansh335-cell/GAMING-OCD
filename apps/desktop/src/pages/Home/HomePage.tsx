import React from 'react';
import { Play, Sparkles, ShieldCheck, Zap, PauseCircle, Activity } from 'lucide-react';
import { useGameStore } from '../../stores/useGameStore';

export const HomePage: React.FC = () => {
  const { games, launchCurrentGame, activeSession } = useGameStore();
  const heroGame = games[0];

  return (
    <div className="p-8 space-y-8">
      {/* Active Game Mode Session Status Banner */}
      {activeSession && (
        <div className="p-4 rounded-xl border border-cyan-500/50 bg-cyan-950/40 text-cyan-200 flex items-center justify-between shadow-[0_0_20px_rgba(6,182,212,0.15)] animate-pulse">
          <div className="flex items-center gap-3">
            <Activity className="w-5 h-5 text-cyan-400" />
            <div>
              <div className="font-bold text-sm text-white">
                Game Mode Active — {activeSession.game_title} (PID: {activeSession.pid})
              </div>
              <div className="text-xs text-cyan-300/80">
                {activeSession.suspended_count} background applications suspended • Auto-resume watcher armed
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold px-3 py-1 bg-cyan-500/20 rounded-lg border border-cyan-400/30">
            <PauseCircle className="w-4 h-4 text-cyan-400" />
            Zero-Loss Reversible Freeze
          </div>
        </div>
      )}

      {/* Hero Banner */}
      {heroGame && (
        <div className="relative rounded-2xl overflow-hidden border border-neutral-800 bg-neutral-900/40 p-8 shadow-2xl">
          <div className="absolute inset-0 bg-gradient-to-r from-neutral-950 via-neutral-950/80 to-transparent z-10" />
          
          <div className="relative z-20 max-w-xl space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" />
              Featured Title
            </div>

            <h1 className="text-4xl font-extrabold tracking-tight text-white">{heroGame.title}</h1>
            <p className="text-neutral-400 text-sm leading-relaxed">
              Ready to launch via {heroGame.platform}. Milestone 1 process isolation and auto-resume enabled.
            </p>

            <div className="flex items-center gap-4 pt-2">
              <button 
                onClick={() => launchCurrentGame(heroGame.id)}
                className="flex items-center gap-2 px-6 py-3 bg-cyan-500 hover:bg-cyan-400 text-neutral-950 font-bold rounded-xl transition shadow-lg shadow-cyan-500/20 active:scale-95"
              >
                <Play className="w-4 h-4 fill-current" />
                Launch Game
              </button>

              <div className="flex items-center gap-2 text-xs text-neutral-400 bg-neutral-900/80 px-3 py-2 rounded-lg border border-neutral-800">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Anti-Cheat Whitelisted</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Quick Dashboard Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="p-5 rounded-xl border border-neutral-800 bg-neutral-900/40">
          <div className="flex items-center gap-3 text-cyan-400 mb-2">
            <Zap className="w-5 h-5" />
            <h3 className="font-semibold text-sm text-neutral-200">Session Lifecycle</h3>
          </div>
          <p className="text-2xl font-bold text-neutral-100">
            {activeSession ? 'Monitoring' : 'Standby'}
          </p>
          <p className="text-xs text-neutral-400 mt-1">Zero manual resume needed upon exit</p>
        </div>

        <div className="p-5 rounded-xl border border-neutral-800 bg-neutral-900/40">
          <div className="flex items-center gap-3 text-emerald-400 mb-2">
            <ShieldCheck className="w-5 h-5" />
            <h3 className="font-semibold text-sm text-neutral-200">Process Guard</h3>
          </div>
          <p className="text-2xl font-bold text-neutral-100">Whitelist Armed</p>
          <p className="text-xs text-neutral-400 mt-1">Audio, Shell & Driver stacks protected</p>
        </div>

        <div className="p-5 rounded-xl border border-neutral-800 bg-neutral-900/40">
          <div className="flex items-center gap-3 text-purple-400 mb-2">
            <Sparkles className="w-5 h-5" />
            <h3 className="font-semibold text-sm text-neutral-200">Reversibility Lock</h3>
          </div>
          <p className="text-2xl font-bold text-neutral-100">Crash-Safe</p>
          <p className="text-xs text-neutral-400 mt-1">Recovery lockfile written to AppData</p>
        </div>
      </div>
    </div>
  );
};
