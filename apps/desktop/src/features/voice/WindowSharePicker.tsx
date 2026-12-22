import { useEffect, useRef, useState } from 'react';
import { listShareWindows, type ShareWindow } from './windowVideoCapture';

interface Props {
  close: () => void;
  share: (hwnd: number, sound: boolean) => void;
  shareScreen: () => void;
}

export function WindowSharePicker({ close, share, shareScreen }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [windows, setWindows] = useState<ShareWindow[]>([]);
  const [choice, setChoice] = useState('');
  const [sound, setSound] = useState(false);
  const [status, setStatus] = useState('Looking for open windows…');

  useEffect(() => {
    const current = dialog.current;
    current?.showModal();
    let active = true;
    let timer: number | undefined;
    const refresh = async () => {
      try {
        const choices = await listShareWindows();
        if (!active) return;
        setWindows(choices);
        setChoice(value => choices.some(item => String(item.hwnd) === value) ? value : '');
        setStatus(choices.length ? '' : 'No application windows are available.');
      } catch {
        if (!active) return;
        setWindows([]);
        setStatus('Could not list windows. You can use the system picker.');
      }
      if (active) timer = window.setTimeout(() => void refresh(), 1500);
    };
    void refresh();
    return () => { active = false; window.clearTimeout(timer); current?.close(); };
  }, []);

  const selected = windows.find(item => String(item.hwnd) === choice);
  return <dialog ref={dialog} className="window-share-picker" aria-labelledby="window-share-title"
    onCancel={event => { event.preventDefault(); close(); }}>
    <h2 id="window-share-title">Share an application</h2>
    <label>Window
      <select value={choice} onChange={event => setChoice(event.target.value)}>
        <option value="">Choose a window</option>
        {windows.map(item => <option key={item.hwnd} value={item.hwnd}>{item.title}{item.minimized ? ' · Minimized' : ''}</option>)}
      </select>
    </label>
    <label><input type="checkbox" checked={sound} onChange={event => setSound(event.target.checked)} /> Share sound</label>
    {status && <p role="status">{status}</p>}
    <footer>
      <button onClick={shareScreen}>System picker (video only)</button>
      <button onClick={close}>Cancel</button>
      <button className="join-voice-button" disabled={!selected} onClick={() => selected && share(selected.hwnd, sound)}>Share</button>
    </footer>
  </dialog>;
}
