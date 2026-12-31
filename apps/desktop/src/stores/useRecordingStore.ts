import { create } from 'zustand';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { readAudioPreferences } from '../services/audioPreferences';
import { canQueueRecordingBytes, writeRecordingBlob } from '../services/recordingChunks';

interface RecordingState {
  recording: boolean;
  busy: boolean;
  path: string;
  message: string;
  start: (quality: 'balanced' | 'high' | 'ultra', microphone: boolean) => Promise<void>;
  stop: () => void;
}

let recorder: MediaRecorder | null = null;
let streams: MediaStream[] = [];
let audioContext: AudioContext | null = null;
let fileId = '';
let writes: Promise<void> = Promise.resolve();
let writeError = '';

function release() {
  streams.forEach(stream => stream.getTracks().forEach(track => track.stop()));
  streams = [];
  if (audioContext) { void audioContext.close(); audioContext = null; }
}

export const useRecordingStore = create<RecordingState>((set, get) => ({
  recording: false, busy: false, path: '', message: '',
  start: async (quality, microphone) => {
    if (get().busy || get().recording) return;
    set({ busy: true, message: '', path: '' });
    try {
      if (!isTauri()) throw new Error('Recording requires the desktop app.');
      if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Screen recording is unavailable in this desktop runtime.');
      }
      const display = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 60 } }, audio: true });
      streams.push(display);
      let mic: MediaStream | undefined;
      if (microphone) {
        const input = readAudioPreferences().input;
        mic = await navigator.mediaDevices.getUserMedia({ audio: input ? { deviceId: { exact: input } } : true });
        streams.push(mic);
      }
      const audioTracks = [...display.getAudioTracks(), ...(mic?.getAudioTracks() ?? [])];
      const output = new MediaStream(display.getVideoTracks());
      if (audioTracks.length) {
        audioContext = new AudioContext();
        const destination = audioContext.createMediaStreamDestination();
        for (const track of audioTracks) audioContext.createMediaStreamSource(new MediaStream([track])).connect(destination);
        await audioContext.resume();
        destination.stream.getAudioTracks().forEach(track => output.addTrack(track));
        streams.push(destination.stream);
      }
      const mimeType = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/mp4', 'video/webm']
        .find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('No supported recording codec is available.');
      const bitrate = { balanced: 8_000_000, high: 20_000_000, ultra: 35_000_000 }[quality];
      const next = new MediaRecorder(output, { mimeType, videoBitsPerSecond: bitrate, audioBitsPerSecond: 256_000 });
      const file = await invoke<{ id: string; path: string }>('start_recording_file', { extension: mimeType.includes('mp4') ? 'mp4' : 'webm' });
      fileId = file.id;
      writes = Promise.resolve();
      writeError = '';
      let pendingBytes = 0;
      recorder = next;
      next.ondataavailable = event => {
        if (!event.data.size) return;
        if (writeError) return;
        if (!canQueueRecordingBytes(pendingBytes, event.data.size)) {
          writeError = 'Disk writes could not keep up with recording. The saved file may be incomplete.';
          if (next.state !== 'inactive') next.stop();
          return;
        }
        pendingBytes += event.data.size;
        const id = file.id;
        writes = writes.then(async () => {
          if (writeError) return;
          await writeRecordingBlob(event.data, bytes =>
            invoke('append_recording_file', bytes, { headers: { 'x-recording-id': id } }));
        }).catch(error => {
          writeError = String(error);
          if (next.state !== 'inactive') next.stop();
        }).finally(() => { pendingBytes -= event.data.size; });
      };
      next.onerror = () => {
        writeError = 'The recording encoder reported an error.';
        if (next.state !== 'inactive') next.stop();
      };
      next.onstop = () => {
        set({ recording: false, busy: true });
        release();
        void (async () => {
          await writes;
          try { await invoke('finish_recording_file', { id: file.id }); }
          catch (error) { writeError ||= String(error); }
          recorder = null;
          fileId = '';
          set({ busy: false, message: writeError ? `Recording incomplete: ${writeError}` : 'Recording saved.' });
        })();
      };
      display.getVideoTracks()[0].onended = () => { if (next.state !== 'inactive') next.stop(); };
      next.start(1000);
      const settings = display.getVideoTracks()[0].getSettings();
      const audioNote = audioTracks.length ? '' : ' No audio track was available.';
      set({ recording: true, busy: false, path: file.path,
        message: `Recording ${settings.width ?? '?'} × ${settings.height ?? '?'} at captured dimensions.${audioNote}` });
    } catch (error) {
      release();
      if (fileId) { try { await invoke('finish_recording_file', { id: fileId }); } catch { /* File may already be closed. */ } }
      fileId = '';
      recorder = null;
      set({ busy: false, recording: false, message: String(error) });
    }
  },
  stop: () => { if (recorder && recorder.state !== 'inactive') recorder.stop(); },
}));
