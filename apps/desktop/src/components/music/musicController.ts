export function musicControllerEnabled() {
  try { return localStorage.getItem('onyx.music.controller-shortcuts') === 'on'; } catch { return false; }
}

export function setMusicControllerEnabled(enabled: boolean) {
  try { localStorage.setItem('onyx.music.controller-shortcuts', enabled ? 'on' : 'off'); } catch { /* Storage unavailable. */ }
  window.dispatchEvent(new Event('onyx-music-preferences'));
}

export function musicControllerAction(buttons: readonly boolean[]): string | null {
  if (!buttons[4] || !buttons[5]) return null;
  if (buttons[12]) return 'toggle';
  if (buttons[14]) return 'previous';
  if (buttons[15]) return 'next';
  return null;
}
