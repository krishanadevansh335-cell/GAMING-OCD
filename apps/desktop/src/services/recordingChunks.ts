// Keep IPC messages small even when the browser delivers a delayed recorder event.
export const RECORDING_CHUNK_BYTES = 4 * 1024 * 1024;
export const MAX_PENDING_RECORDING_BYTES = 128 * 1024 * 1024;

export function canQueueRecordingBytes(pending: number, incoming: number): boolean {
  return Number.isSafeInteger(pending) && Number.isSafeInteger(incoming)
    && pending >= 0 && incoming >= 0 && pending + incoming <= MAX_PENDING_RECORDING_BYTES;
}

export async function writeRecordingBlob(
  blob: Blob,
  write: (bytes: Uint8Array) => Promise<unknown>,
): Promise<void> {
  for (let offset = 0; offset < blob.size; offset += RECORDING_CHUNK_BYTES) {
    const bytes = new Uint8Array(await blob.slice(offset, offset + RECORDING_CHUNK_BYTES).arrayBuffer());
    await write(bytes);
  }
}
