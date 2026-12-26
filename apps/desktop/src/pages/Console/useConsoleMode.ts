import { useCallback, useRef, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { createFullscreenSession } from './fullscreenSession';

/** Console mode is deliberately transient so startup always returns to the desktop. */
export function useConsoleMode() {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const requestedOpen = useRef(false);
  const fullscreen = useRef<ReturnType<typeof createFullscreenSession> | null>(null);
  if (!fullscreen.current) fullscreen.current = createFullscreenSession(getCurrentWindow);

  const enter = useCallback(() => {
    if (requestedOpen.current) return;
    requestedOpen.current = true;
    setNotice('');
    setOpen(true);
    if (!isTauri()) return;
    void fullscreen.current!.enter().catch(() => {
      setNotice('Fullscreen could not be enabled. Console Mode is still available in this window.');
    });
  }, []);

  const exit = useCallback(() => {
    if (!requestedOpen.current) return;
    requestedOpen.current = false;
    setOpen(false);
    if (!isTauri()) return;
    void fullscreen.current!.exit().catch(() => {
      setNotice('Could not restore the previous window size. Use the window controls to exit fullscreen.');
    });
  }, []);

  return { open, notice, enter, exit };
}
