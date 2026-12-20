import React from 'react';
import { HardDrive, ShieldAlert } from 'lucide-react';

export const SettingsPage: React.FC = () => (
  <div className="gcc-content-page gcc-settings-page">
    <header className="gcc-page-header">
      <h2 className="text-2xl font-bold tracking-tight text-white">Settings</h2>
      <p className="text-sm text-neutral-400">System integration availability</p>
    </header>

    <section className="max-w-3xl rounded-xl border border-neutral-800 bg-neutral-900/40 p-6">
      <div className="flex items-center gap-3">
        <HardDrive className="h-6 w-6 text-neutral-400" />
        <h3 className="font-bold text-neutral-100">Operating system handoff</h3>
        <span className="ml-auto rounded-full border border-amber-800/60 bg-amber-950/40 px-3 py-1 text-xs font-semibold text-amber-300">Unavailable</span>
      </div>
      <p className="mt-4 flex items-start gap-2 text-sm text-neutral-400">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
        GCC has no verified, non-destructive boot manager integration on this system. OS handoff controls will be available after that integration is implemented and validated.
      </p>
    </section>
  </div>
);
