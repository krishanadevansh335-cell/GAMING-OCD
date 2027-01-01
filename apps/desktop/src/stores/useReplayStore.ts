import { create } from 'zustand';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { writeRecordingBlob } from '../services/recordingChunks';

export interface ReplayClip { id: string; bytes: number; created_ms: number }
type Segment = { blob: Blob; duration: number };
const MAX_BYTES = 256 * 1024 * 1024;
let stream: MediaStream | null = null;
let recorder: MediaRecorder | null = null;
let segments: Segment[] = [];
let timer: number | undefined;
let recording = false;
let started = 0;
let stopping: (() => void) | null = null;
let rotating: Promise<void> | null = null;

function release() {
  recording = false;
  window.clearTimeout(timer);
  if (isTauri()) void invoke('replay_hotkey_stop').catch(() => {});
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
}
function beginSegment(mime: string) {
  if (!recording || !stream) return;
  const current = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  recorder = current;
  started = performance.now();
  current.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  current.onerror = () => { release(); useReplayStore.setState({ active: false, message: 'Replay encoder failed.' }); };
  current.onstop = () => {
    if (!recording) {
      recorder = null;
      const resolve = stopping; stopping = null; resolve?.();
      return;
    }
    const duration = Math.max(1, performance.now() - started);
    const blob = new Blob(chunks, { type: mime });
    if (blob.size) segments.push({ blob, duration });
    let bytes = segments.reduce((sum, s) => sum + s.blob.size, 0);
    let ms = segments.reduce((sum, s) => sum + s.duration, 0);
    while (segments.length > 1 && (bytes > MAX_BYTES || ms > 305_000)) {
      const removed = segments.shift()!; bytes -= removed.blob.size; ms -= removed.duration;
    }
    useReplayStore.setState({ buffered: ms / 1000 });
    recorder = null;
    const resolve = stopping; stopping = null;
    if (recording) {
      try { beginSegment(mime); }
      catch (error) { release(); useReplayStore.setState({ active: false, message: String(error) }); }
    }
    resolve?.();
  };
  current.start();
  timer = window.setTimeout(() => { if (current.state !== 'inactive') current.stop(); }, 5000);
}
function rotate(): Promise<void> {
  if (rotating) return rotating;
  window.clearTimeout(timer);
  if (!recorder || recorder.state === 'inactive') return Promise.resolve();
  rotating = new Promise<void>(resolve => { stopping = resolve; recorder!.stop(); }).finally(() => { rotating = null; });
  return rotating;
}

interface ReplayState {
  active: boolean; busy: boolean; buffered: number; message: string; clips: ReplayClip[]; available: boolean | null;
  refresh: () => Promise<void>; start: () => Promise<void>; stop: () => void; save: (seconds: number) => Promise<void>;
  trim: (id: string, start: number, end: number) => Promise<void>;
}
export const useReplayStore = create<ReplayState>((set, get) => ({
  active: false, busy: false, buffered: 0, message: '', clips: [], available: null,
  refresh: async () => {
    if (!isTauri()) return;
    try { const [available, clips] = await Promise.all([invoke<boolean>('replay_status'), invoke<ReplayClip[]>('replay_list')]); set({ available, clips }); }
    catch (error) { set({ message: String(error) }); }
  },
  start: async () => {
    if (get().busy || recording) return;
    set({ busy: true, message: '' });
    try {
      if (!isTauri() || !navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') throw Error('Screen capture is unavailable.');
      if (get().available !== true) throw Error('Install FFmpeg and make it available on PATH to save clips.');
      const mime = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
      if (!mime) throw Error('WebM capture is unavailable.');
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 60 } }, audio: true });
      segments = []; recording = true;
      stream.getVideoTracks()[0].onended = () => get().stop();
      beginSegment(mime);
      set({ active: true, buffered: 0, message: 'Replay buffer is running.' });
      try {
        await invoke('replay_hotkey_start');
        set({ message: 'Replay buffer is running. Ctrl+Shift+F9 saves the last 30 seconds.' });
      } catch (error) { set({ message: 'Capture is running. Global shortcut unavailable: ' + String(error) }); }
    } catch (error) { release(); set({ active: false, message: String(error) }); }
    finally { set({ busy: false }); }
  },
  stop: () => {
    release();
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    segments = [];
    set({ active: false, buffered: 0, message: 'Replay buffer stopped.' });
  },
  save: async seconds => {
    if (!recording || get().busy || ![30, 60, 120, 300].includes(seconds)) return;
    set({ busy: true, message: 'Saving replay…' });
    let id: string | null = null;
    try {
      await rotate();
      const selected: Segment[] = [];
      let duration = 0;
      for (let i = segments.length - 1; i >= 0 && duration < seconds * 1000; i--) {
        selected.unshift(segments[i]); duration += segments[i].duration;
      }
      if (!selected.length) throw Error('No replay data is available yet.');
      id = await invoke<string>('replay_begin');
      for (let i = 0; i < selected.length; i++) {
        const index = i, replayId = id;
        await writeRecordingBlob(selected[i].blob, bytes => invoke('replay_append', bytes, {
          headers: { 'x-replay-id': replayId, 'x-segment-index': String(index) },
        }));
      }
      await invoke('replay_finish', { id, count: selected.length, offsetMs: Math.max(0, Math.round(duration - seconds * 1000)) });
      id = null;
      await get().refresh();
      set({ message: 'Replay saved to the clip gallery.' });
    } catch (error) { set({ message: String(error) }); }
    finally { if (id) await invoke('replay_cancel', { id }).catch(() => {}); set({ busy: false }); }
  },
  trim: async (id, start, end) => {
    if (get().busy) return;
    set({ busy: true, message: 'Trimming clip…' });
    try {
      await invoke('replay_trim', { id, startMs: Math.round(start * 1000), endMs: Math.round(end * 1000) });
      await get().refresh(); set({ message: 'Trimmed copy saved.' });
    } catch (error) { set({ message: String(error) }); }
    finally { set({ busy: false }); }
  },
}));
