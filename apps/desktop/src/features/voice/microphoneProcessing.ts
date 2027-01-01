import type { LocalAudioTrack } from 'livekit-client';
import { createProcessingGraph, readProcessing, type AudioProcessing } from '../../services/audioProcessing';

type Processor = Parameters<LocalAudioTrack['setProcessor']>[0];

export class OnyxMicrophoneProcessor implements Processor {
  name = 'onyx-microphone';
  processedTrack?: MediaStreamTrack;
  private graph?: Awaited<ReturnType<typeof createProcessingGraph>>;
  private destination?: MediaStreamAudioDestinationNode;

  async init(options: { track: MediaStreamTrack; audioContext: AudioContext }) {
    const context = options.audioContext;
    const source = context.createMediaStreamSource(new MediaStream([options.track]));
    try {
      this.graph = await createProcessingGraph(context, source, readProcessing());
      this.destination = context.createMediaStreamDestination();
      this.graph.output.connect(this.destination);
      this.processedTrack = this.destination.stream.getAudioTracks()[0];
      if (!this.processedTrack) throw new Error('Audio processing could not create an output track.');
    } catch (error) { source.disconnect(); await this.destroy(); throw error; }
  }
  async restart(options: { track: MediaStreamTrack; audioContext: AudioContext }) {
    await this.destroy();
    await this.init(options);
  }
  update(settings: AudioProcessing) { this.graph?.update(settings); }
  async destroy() {
    this.processedTrack?.stop();
    this.processedTrack = undefined;
    this.graph?.disconnect();
    this.destination?.disconnect();
    this.graph = undefined;
    this.destination = undefined;
  }
}
