import { invoke } from '@tauri-apps/api/core';
import { AudioPresets, Room, Track } from 'livekit-client';

export async function runLoopbackPoc(
  room: Room,
  handle: number,
  signal: AbortSignal,
  report: (message: string) => void,
) {
  const context = new AudioContext({ sampleRate: 44100 });
  let track: MediaStreamTrack | undefined;
  let processor: AudioWorkletNode | undefined;
  let timer: number | undefined;
  let nativeStarted = false;
  try {
    await context.resume();
    await context.audioWorklet.addModule(`${import.meta.env.BASE_URL}window-share-audio.worklet.js`);
    signal.throwIfAborted();
    const destination = context.createMediaStreamDestination();
    processor = new AudioWorkletNode(context, 'loopback-poc', {
      numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
    });
    processor.connect(destination);
    processor.port.onmessage = ({ data }) => {
      report(`Sharing sound · ${data.underruns} underruns · ${data.dropped} frames dropped · ${Math.round(data.queuedMs)} ms queued`);
    };
    await invoke('loopback_start', { handle });
    nativeStarted = true;
    signal.throwIfAborted();
    track = destination.stream.getAudioTracks()[0];
    if (!track) throw new Error('WebView2 did not create a screen-share audio track.');

    const activeProcessor = processor;
    const playback = new Promise<void>((resolve, reject) => {
      signal.addEventListener('abort', () => resolve(), { once: true });
      const pull = async () => {
        if (signal.aborted) return;
        try {
          const bytes = await invoke<ArrayBuffer>('loopback_read');
          if (signal.aborted) return;
          if (bytes.byteLength > 0) activeProcessor.port.postMessage(bytes, [bytes]);
          timer = window.setTimeout(() => void pull(), 12);
        } catch (error) { reject(error); }
      };
      void pull();
    });
    const publishing = room.localParticipant.publishTrack(track, {
      source: Track.Source.ScreenShareAudio,
      forceStereo: true,
      dtx: false,
      audioPreset: AudioPresets.musicHighQualityStereo,
    });
    try {
      await Promise.race([publishing, playback]);
      await playback;
    } finally {
      // A pending publication must also be removed if capture failed first.
      const capturedTrack = track;
      void publishing.then(() => room.localParticipant.unpublishTrack(capturedTrack, true)).catch(() => {});
    }
  } finally {
    window.clearTimeout(timer);
    track?.stop();
    processor?.disconnect();
    processor?.port.close();
    if (nativeStarted) await invoke('loopback_stop').catch(() => {});
    await context.close();
  }
}
