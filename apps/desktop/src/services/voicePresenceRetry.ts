// Only use for read-only presence requests. Token issuance must never use this helper.
export function isTemporaryVoiceError(error: unknown): boolean {
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : '';
  return message === 'Voice connection failed.' || /^Voice temporarily unavailable; retry-after=\d+\.$/.test(message);
}

export function retryDelay(attempt: number, error: unknown, random = Math.random): number {
  const message = typeof error === 'string' ? error : error instanceof Error ? error.message : '';
  const seconds = Number(/retry-after=(\d+)/.exec(message)?.[1] ?? 0);
  return Math.max(seconds * 1000, Math.min(8000, 1000 * 2 ** attempt) + Math.floor(random() * 400));
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error('Cancelled')); return; }
    const abort = () => { clearTimeout(timer); reject(new Error('Cancelled')); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve(); }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

export async function retryVoicePresence<T>(request: () => Promise<T>, signal: AbortSignal, onRetry: () => void): Promise<T> {
  const deadline = Date.now() + 70000;
  for (let attempt = 0; ; attempt++) {
    if (signal.aborted) throw new Error('Cancelled');
    try {
      const result = await request();
      if (signal.aborted) throw new Error('Cancelled');
      return result;
    }
    catch (error) {
      if (signal.aborted || !isTemporaryVoiceError(error) || attempt >= 2) throw error;
      const wait = retryDelay(attempt, error);
      if (Date.now() + wait + 10000 > deadline) throw error;
      onRetry();
      await delay(wait, signal);
    }
  }
}
