import { useEffect, useState } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { useDialogs } from '../../components/dialogs/DialogProvider';

export function PlatformHandoff() {
  const { confirm } = useDialogs();
  const [os, setOs] = useState('Checking platform');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!isTauri()) { setOs('Browser preview'); return; }
    void invoke<string>('get_current_os').then(setOs).catch(() => setOs('Platform unavailable'));
  }, []);
  const target = os === 'Windows' ? 'Bazzite Linux' : os === 'Bazzite Linux' ? 'Windows' : null;
  async function restart() {
    if (!target || busy) return;
    const approved = await confirm(`Restart into ${target}? Save your work first. ONYX will request a one-time boot selection. Administrator permissions may be required, and BitLocker may request a recovery key.`);
    if (!approved) return;
    setBusy(true);
    try {
      setNotice(await invoke<string>('request_os_reboot', { targetOs: target, confirmation: 'RESTART' }));
    } catch (error) { setNotice(String(error)); }
    finally { setBusy(false); }
  }
  return <section className="gcc-card space-y-3">
    <h3 className="text-base font-bold">Operating system</h3>
    <p className="text-sm text-neutral-400">Current platform · {os}</p>
    <p className="text-xs text-neutral-400">Restart requires a detectable boot entry. If unavailable, use your firmware boot menu.</p>
    {target && <button className="gcc-btn" disabled={busy} onClick={() => void restart()}>Restart into {target}</button>}
    {notice && <p role="status" className="gcc-alert">{notice}</p>}
  </section>;
}
