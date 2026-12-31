export interface FullscreenWindow {
  isFullscreen(): Promise<boolean>;
  setFullscreen(value: boolean): Promise<void>;
}

/** Serialize window transitions and preserve the state from before Console Mode. */
export function createFullscreenSession(getWindow: () => FullscreenWindow) {
  let previous: boolean | null = null;
  let queue = Promise.resolve();
  function enqueue(action: () => Promise<void>) {
    const result = queue.then(action);
    queue = result.catch(() => {});
    return result;
  }
  return {
    enter: () => enqueue(async () => {
      if (previous !== null) return;
      const window = getWindow();
      const wasFullscreen = await window.isFullscreen();
      if (!wasFullscreen) await window.setFullscreen(true);
      previous = wasFullscreen;
    }),
    exit: () => enqueue(async () => {
      if (previous === null) return;
      const wasFullscreen = previous;
      await getWindow().setFullscreen(wasFullscreen);
      previous = null;
    }),
  };
}
