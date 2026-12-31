import { useEffect, useRef, useState } from 'react';
import { shortcutFromEvent, shortcutLabel, supportsPushToTalk, type TalkSettings, type TalkShortcut } from './pushToTalk';

interface Props {
  settings: TalkSettings;
  changeSettings: (settings: TalkSettings) => void;
  setSetupOpen: (open: boolean) => void;
}

export function PushToTalkSettings({ settings, changeSettings, setSetupOpen }: Props) {
  const [open, setOpen] = useState(false);
  const [candidate, setCandidate] = useState<TalkShortcut | null>(null);
  const [saved, setSaved] = useState(false);
  const [detected, setDetected] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (!open) return;
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); setSetupOpen(false); };
  }, [open, setSetupOpen]);

  useEffect(() => {
    if (saved) dialog.current?.querySelector<HTMLButtonElement>('[data-shortcut-done]')?.focus();
  }, [saved]);

  const show = () => {
    setSetupOpen(true);
    setCandidate(settings.shortcut);
    setSaved(false);
    setDetected(false);
    setInvalid(false);
    setOpen(true);
  };

  return <div className="space-y-2">
    <label className="block text-sm text-white">
      Input mode
      <select className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 p-2 text-sm"
        value={settings.mode} onChange={event => {
          if (event.target.value === 'activity') changeSettings({ ...settings, mode: 'activity' });
          else show();
        }}>
        <option value="activity">Voice Activity</option>
        <option value="push-to-talk" disabled={!supportsPushToTalk}>Push-to-Talk</option>
      </select>
    </label>
    {settings.mode === 'push-to-talk' && settings.shortcut && <div className="flex items-center gap-3 text-sm">
      <kbd>{shortcutLabel(settings.shortcut)}</kbd>
      <button type="button" className="rounded-lg border border-neutral-700 px-3 py-1" onClick={show}>Change shortcut</button>
    </div>}
    {open && <dialog ref={dialog} className="window-share-picker" aria-label="Push-to-Talk shortcut"
      onCancel={event => { event.preventDefault(); setOpen(false); }}
      onKeyDown={event => {
        if (event.key === 'Escape' || event.key === 'Tab' || event.key === 'Enter' || event.repeat) return;
        if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const shortcut = shortcutFromEvent(event.nativeEvent);
        if (saved) {
          if (shortcut && candidate && shortcutLabel(shortcut) === shortcutLabel(candidate)) setDetected(true);
        } else {
          setCandidate(shortcut);
          setInvalid(!shortcut);
        }
      }} onKeyUp={() => setDetected(false)} onBlur={() => setDetected(false)}>
      <h2>Push-to-Talk shortcut</h2>
      <p>{invalid ? 'Choose a letter, number, space, or function key.' : saved ? 'Hold your shortcut to check it.' : 'Press the key or combination you want to use.'}</p>
      {candidate && <p><kbd>{shortcutLabel(candidate)}</kbd></p>}
      {saved && <p role="status">{detected ? 'Key detected' : 'Waiting for key'}</p>}
      <footer>
        {saved ? <button type="button" data-shortcut-done onClick={() => setOpen(false)}>Done</button> : <>
          <button type="button" onClick={() => setOpen(false)}>Cancel</button>
          <button type="button" disabled={!candidate} className="join-voice-button" onClick={() => {
            if (!candidate) return;
            changeSettings({ mode: 'push-to-talk', shortcut: candidate });
            setSaved(true);
          }}>Save</button>
        </>}
      </footer>
    </dialog>}
  </div>;
}
