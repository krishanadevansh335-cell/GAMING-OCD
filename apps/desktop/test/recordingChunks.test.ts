import { describe, expect, it } from 'vitest';
import { canQueueRecordingBytes, MAX_PENDING_RECORDING_BYTES, RECORDING_CHUNK_BYTES, writeRecordingBlob } from '../src/services/recordingChunks';

describe('recording IPC chunks', () => {
  it('bounds pending recording data', () => {
    expect(canQueueRecordingBytes(MAX_PENDING_RECORDING_BYTES - 1, 1)).toBe(true);
    expect(canQueueRecordingBytes(MAX_PENDING_RECORDING_BYTES, 1)).toBe(false);
    expect(canQueueRecordingBytes(-1, 1)).toBe(false);
  });
  it('writes delayed large events in order within the chunk limit', async () => {
    const data = new Uint8Array(RECORDING_CHUNK_BYTES + 3);
    data[0] = 12;
    data[RECORDING_CHUNK_BYTES] = 34;
    const chunks: Uint8Array[] = [];
    await writeRecordingBlob(new Blob([data]), async chunk => { chunks.push(chunk); });
    expect(chunks.map(c => c.length)).toEqual([RECORDING_CHUNK_BYTES, 3]);
    expect(chunks.map(c => c[0])).toEqual([12, 34]);
  });

  it('stops writing after an IPC error', async () => {
    let writes = 0;
    await expect(writeRecordingBlob(new Blob([new Uint8Array(RECORDING_CHUNK_BYTES + 1)]), async () => {
      writes++;
      throw new Error('disk full');
    })).rejects.toThrow('disk full');
    expect(writes).toBe(1);
  });
});
