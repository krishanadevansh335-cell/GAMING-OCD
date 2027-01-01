import { Download, ExternalLink, RefreshCw } from 'lucide-react';
import { isTauri } from '@tauri-apps/api/core';
import { PageContainer } from '../components/layout/PageContainer';
import { Button } from '../components/common/Button';
import { useUpdaterStore } from '../store/useUpdaterStore';
import { useEffectiveReducedMotion } from '../hooks/useEffectiveReducedMotion';
import waveBackdropImg from '../assets/wave-forest-crimson.jpg';

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function DownloadsPage() {
  const desktop = isTauri();
  const { reducedMotion } = useEffectiveReducedMotion();
  const {
    status,
    pendingUpdate,
    error,
    downloadedBytes,
    contentLength,
    checkForUpdate,
    installUpdate,
    restartApp,
  } = useUpdaterStore();
  const busy = status === 'checking' || status === 'downloading' || status === 'installing';
  const progress = contentLength ? Math.min(100, Math.round(downloadedBytes / contentLength * 100)) : null;
  const updateLabel = {
    idle: desktop ? 'Ready to check for updates.' : 'Update checks are available in the installed desktop app.',
    checking: 'Checking GitHub releases for a signed GCC update…',
    available: `GCC ${pendingUpdate?.version ?? ''} is ready to install.`,
    'up-to-date': 'GCC is up to date.',
    downloading: 'Downloading the signed GCC update…',
    installing: 'Installing the update and restarting GCC…',
    'restart-required': 'The update is installed. Restart the launcher to continue.',
    error: error ?? 'The update check failed.',
    unsupported: error ?? 'Update checks are available in the installed desktop app.',
  }[status];

  return (
    <PageContainer title="Downloads" subtitle="GCC updates and your game launcher downloads.">
      <div className="grid flex-1 gap-4 xl:grid-cols-[1.15fr_.85fr]">
        <section className="relative flex min-h-[280px] flex-col overflow-hidden rounded-[18px] border border-[#242D28] bg-[#080B0A] p-5 shadow-[0_14px_40px_rgba(0,0,0,0.45)] sm:p-6">
          <img src={waveBackdropImg} alt="" aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-cover object-bottom opacity-70" />
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#080b0ad9] via-[#080b0a91] to-[#080b0a3d]" />
          <div className="relative z-10 flex items-start justify-between gap-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#bca4a0]">Application</p>
              <h2 className="mt-1 flex items-center gap-2 text-xl font-bold text-[#f3e8e1]"><Download size={19} /> GCC updates</h2>
            </div>
            <span className={`rounded-full border px-2.5 py-1 text-[10px] ${status === 'error' ? 'border-rose-300/30 text-rose-200' : status === 'up-to-date' ? 'border-[#efe6de]/30 text-[#efe6de]' : 'border-[#72444a] text-[#d7c3bd]'}`}>
              {status === 'available' ? 'Update available' : status === 'downloading' || status === 'installing' ? 'In progress' : status === 'up-to-date' ? 'Current' : 'Signed releases'}
            </span>
          </div>
          <p role={status === 'error' ? 'alert' : 'status'} className="relative z-10 mt-5 max-w-xl text-sm text-[#eadbd5]">{updateLabel}</p>
          {status === 'available' && pendingUpdate?.body && <p className="relative z-10 mt-3 max-h-28 overflow-auto whitespace-pre-wrap rounded-lg border border-[#6b3a40] bg-[#2c0b0fcc] p-3 text-xs leading-relaxed text-[#d8c1bb]">{pendingUpdate.body}</p>}
          {(status === 'downloading' || status === 'installing') && (
            <div className="relative z-10 mt-4 max-w-xl">
              <div className="mb-2 flex justify-between gap-3 text-xs text-[#d2beba]">
                <span>{formatBytes(downloadedBytes)}{contentLength ? ` / ${formatBytes(contentLength)}` : ''}</span>
                {progress !== null && <span>{progress}%</span>}
              </div>
              <progress className="h-2 w-full accent-[#efe6de]" max={contentLength ?? Math.max(downloadedBytes, 1)} value={downloadedBytes} aria-label="GCC update download progress" />
            </div>
          )}
          {error && status === 'error' && <p className="relative z-10 mt-3 rounded-lg border border-rose-300/20 bg-rose-950/35 p-3 text-xs text-rose-100">{error}</p>}
          <div className="relative z-10 mt-auto flex flex-wrap gap-2 pt-6">
            <Button variant="outline" size="sm" disabled={!desktop || busy} icon={<RefreshCw size={14} className={status === 'checking' && !reducedMotion ? 'animate-spin' : ''} />} onClick={() => void checkForUpdate()}>
              {status === 'checking' ? 'Checking…' : 'Check for updates'}
            </Button>
            {pendingUpdate && status === 'available' && <Button variant="crimson" size="sm" disabled={!desktop} icon={<Download size={14} />} onClick={() => void installUpdate()}>
              Install {pendingUpdate.version} and restart
            </Button>}
            {status === 'restart-required' && <Button variant="crimson" size="sm" onClick={() => void restartApp()}>Restart launcher</Button>}
          </div>
        </section>

        <section className="flex min-h-[280px] flex-col rounded-[18px] border border-[#242D28] bg-[#101513]/90 p-5 sm:p-6">
          <p className="text-[10px] font-bold uppercase tracking-[.16em] text-[#9AA59E]">Games and content</p>
          <h2 className="mt-1 flex items-center gap-2 text-xl font-bold text-[#EEF2EF]"><Download size={19} /> Launcher downloads</h2>
          <div className="my-5 flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#39443d] bg-[#0b0e0d]/70 p-5 text-center">
            <Download size={30} className="text-[#aeb8b1]" />
            <strong className="mt-3 text-sm text-[#EEF2EF]">No GCC-managed game downloads</strong>
            <p className="mt-2 max-w-sm text-xs leading-relaxed text-[#9AA59E]">Steam, Epic, and Heroic own their download queues. GCC leaves installs and updates in those launchers and does not report their progress as if it could control it.</p>
          </div>
          <p className="flex items-center gap-2 text-xs text-[#9AA59E]"><ExternalLink size={14} /> Open the game’s launcher to pause, resume, or check download speed.</p>
        </section>
      </div>
    </PageContainer>
  );
}
