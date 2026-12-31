import { isTauri } from '@tauri-apps/api/core';

export interface TalkShortcut { key: number; ctrl: boolean; alt: boolean; shift: boolean }
export interface TalkSettings { mode: 'activity' | 'push-to-talk'; shortcut: TalkShortcut | null }
const storageKey = 'gaming-ocd.voice.input-mode';
export const supportsPushToTalk = isTauri() && /Windows/i.test(navigator.userAgent);

export function shortcutFromEvent(event: KeyboardEvent): TalkShortcut | null {
  if (event.metaKey || (event.altKey && event.ctrlKey && event.code === 'Delete')) return null;
  const { code } = event;
  let key: number;
  if (/^Numpad[0-9]$/.test(code)) key = 0x60 + Number(code.slice(6));
  else if (/^[a-z0-9]$/i.test(event.key)) key = event.key.toUpperCase().charCodeAt(0);
  else if (/^Key[A-Z]$/.test(code)) key = code.charCodeAt(3);
  else if (/^Digit[0-9]$/.test(code)) key = code.charCodeAt(5);
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) key = 0x6f + Number(code.slice(1));
  else if (code === 'Space') key = 0x20;
  else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(event.key)) key = 0x6f + Number(event.key.slice(1));
  else if (event.key === ' ') key = 0x20;
  else return null;
  // Keep Windows' task-switch and system menu shortcuts out of the picker.
  if (event.altKey && (key === 0x20 || key === 0x73)) return null;
  return { key, ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey };
}

export function shortcutLabel({ key, ctrl, alt, shift }: TalkShortcut) {
  const label = key === 0x20 ? 'Space' : key >= 0x70 ? `F${key - 0x6f}`
    : key >= 0x60 ? `Num ${key - 0x60}` : String.fromCharCode(key);
  return [ctrl && 'Ctrl', alt && 'Alt', shift && 'Shift', label].filter(Boolean).join(' + ');
}

export function readTalkSettings(): TalkSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    const candidate = saved.shortcut;
    const key = candidate?.key;
    const shortcut = Number.isInteger(key)
      && (key === 0x20 || (key >= 0x30 && key <= 0x39) || (key >= 0x41 && key <= 0x5a) || (key >= 0x60 && key <= 0x69) || (key >= 0x70 && key <= 0x87))
      && typeof candidate.ctrl === 'boolean' && typeof candidate.alt === 'boolean' && typeof candidate.shift === 'boolean'
      ? candidate as TalkShortcut : null;
    return { mode: shortcut && saved.mode === 'push-to-talk' ? 'push-to-talk' : 'activity', shortcut };
  } catch { return { mode: 'activity', shortcut: null }; }
}

export function saveTalkSettings(settings: TalkSettings) {
  try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch { /* Storage may be unavailable. */ }
}
