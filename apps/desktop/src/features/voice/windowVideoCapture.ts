import { invoke, isTauri } from '@tauri-apps/api/core';

interface GeneratedVideoTrack { track?: MediaStreamTrack; writable: WritableStream<unknown> }
export interface ShareWindow { hwnd: number; title: string; minimized: boolean }
export const nativeWindowSharing = isTauri() && /Windows/i.test(navigator.userAgent)
  && 'MediaStreamTrackGenerator' in window && 'VideoFrame' in window;
export const listShareWindows = () => invoke<ShareWindow[]>('list_native_poc_windows');
export const startWindowVideo = (hwnd: number, fullHd = false) => invoke('start_native_poc_capture', { hwnd, fullHd });
export const stopWindowVideo = () => invoke('stop_native_poc_capture');
export const readWindowVideoStats = () => invoke<{
  active: boolean; frames: number; resizeWallMsPerFrame: number;
}>('native_poc_capture_stats');
interface VideoFrameLike { close: () => void }
interface VideoFrameConstructorLike {
  new(source: BufferSource, init: { format: 'RGBA'; codedWidth: number; codedHeight: number; timestamp: number }): VideoFrameLike;
}
const POC_HEADER_BYTES = 32;

export function createSharedBufferTrack() {
  const scope = window as Window & {
    MediaStreamTrackGenerator?: new (options: { kind: 'video' }) => GeneratedVideoTrack;
    VideoFrame?: VideoFrameConstructorLike;
    chrome?: { webview?: {
      addEventListener: (type: string, listener: (event: Event & { getBuffer?: () => ArrayBuffer }) => void) => void;
      removeEventListener: (type: string, listener: (event: Event & { getBuffer?: () => ArrayBuffer }) => void) => void;
      releaseBuffer?: (buffer: ArrayBuffer) => void;
    } };
  };
  const Generator = scope.MediaStreamTrackGenerator;
  const VideoFrameType = scope.VideoFrame;
  const bridge = scope.chrome?.webview;
  if (!Generator || !VideoFrameType || !bridge) throw new Error('Native WebView2 video frame bridge is unavailable.');

  const generated = new Generator({ kind: 'video' });
  const track = generated.track ?? (generated as unknown as MediaStreamTrack);
  track.contentHint = 'motion';
  const writer = generated.writable.getWriter();
  let sequence = 0;
  let writing = false;
  let accepted = 0;
  let backpressureDrops = 0;
  let overwritten = 0;
  let stopped = false;
  let resolveReady: (() => void) | undefined;
  let rejectReady: ((reason: Error) => void) | undefined;
  const ready = new Promise<void>((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  void ready.catch(() => {});
  const timeout = window.setTimeout(() => rejectReady?.(new Error('WebView2 did not deliver the native shared frame buffer.')), 5000);

  const onSharedBuffer = (event: Event & { getBuffer?: () => ArrayBuffer }) => {
    if (typeof event.getBuffer !== 'function') return;
    const frameBuffer = event.getBuffer();
    if (frameBuffer.byteLength < POC_HEADER_BYTES) {
      bridge.releaseBuffer?.(frameBuffer);
      return;
    }
    if (stopped || writing || writer.desiredSize === null || writer.desiredSize <= 0) {
      if (!stopped) backpressureDrops++;
      bridge.releaseBuffer?.(frameBuffer);
      return;
    }
    const view = new DataView(frameBuffer);
    const before = view.getUint32(0, true);
    const width = view.getUint32(4, true);
    const height = view.getUint32(8, true);
    const byteLength = view.getUint32(12, true);
    const capturedEpochMicros = Number(view.getBigUint64(16, true));
    if (!before || before === sequence || !width || !height || byteLength !== width * height * 4 || byteLength > frameBuffer.byteLength - POC_HEADER_BYTES) {
      bridge.releaseBuffer?.(frameBuffer);
      return;
    }
    const frameData = new Uint8Array(frameBuffer, POC_HEADER_BYTES, byteLength).slice();
    const after = view.getUint32(0, true);
    if (before !== after) {
      overwritten++;
      bridge.releaseBuffer?.(frameBuffer);
      return;
    }
    sequence = after;
    const captureTimestampUs = capturedEpochMicros - Math.round(performance.timeOrigin * 1000);
    let frame: VideoFrameLike;
    try {
      frame = new VideoFrameType(frameData, {
        format: 'RGBA', codedWidth: width, codedHeight: height,
        timestamp: Math.max(0, captureTimestampUs),
      });
    } catch (cause) {
      bridge.releaseBuffer?.(frameBuffer);
      rejectReady?.(cause instanceof Error ? cause : new Error(String(cause)));
      return;
    }
    bridge.releaseBuffer?.(frameBuffer);
    writing = true;
    void writer.write(frame).then(() => { accepted++; resolveReady?.(); }).catch((cause: unknown) => {
      frame.close();
      rejectReady?.(cause instanceof Error ? cause : new Error(String(cause)));
    }).finally(() => { writing = false; });
  };
  bridge.addEventListener('sharedbufferreceived', onSharedBuffer);

  return {
    track,
    ready,
    stats: () => ({ accepted, backpressureDrops, overwritten }),
    stop: async () => {
      stopped = true;
      window.clearTimeout(timeout);
      bridge.removeEventListener('sharedbufferreceived', onSharedBuffer);
      try { await writer.close(); } catch { /* already closed by track stop */ }
      track.stop();
    },
  };
}
