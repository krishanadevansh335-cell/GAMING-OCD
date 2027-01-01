import { useEffect, type RefObject } from 'react';
import { LocalAudioTrack, RoomEvent, Track, type Room } from 'livekit-client';
import { processingEvent, readProcessing } from '../../services/audioProcessing';
import { OnyxMicrophoneProcessor } from './microphoneProcessing';

export function useMicrophoneProcessing(
  roomRef: RefObject<Room | null>, status: string, report: (message: string) => void,
) {
  useEffect(() => {
    const room = roomRef.current;
    if (!room || status !== 'connected') return;
    let disposed = false;
    let context: AudioContext | undefined;
    let owner: LocalAudioTrack | undefined;
    let processor: OnyxMicrophoneProcessor | undefined;
    let queue = Promise.resolve();
    async function release() {
      if (owner && processor) {
        const active = owner.getProcessor();
        if (active === processor) await owner.stopProcessor().catch(() => {});
        if (!active || active === processor) await owner.setAudioContext(undefined).catch(() => {});
      }
      owner = undefined; processor = undefined;
      if (context) await context.close().catch(() => {});
      context = undefined;
    }
    function sync() {
      queue = queue.catch(() => {}).then(async () => {
        if (disposed) return;
        const settings = readProcessing();
        const track = room!.localParticipant.getTrackPublication(Track.Source.Microphone)?.audioTrack;
        if (!settings.enabled || !(track instanceof LocalAudioTrack)) { await release(); return; }
        if (track === owner && processor && track.getProcessor() === processor) {
          processor.update(settings);
          return;
        }
        await release();
        if (disposed || track.getProcessor()) return;
        context = new AudioContext();
        try {
          await context.resume();
          await track.setAudioContext(context);
          processor = new OnyxMicrophoneProcessor();
          owner = track;
          await track.setProcessor(processor);
          if (disposed) await release();
        } catch (error) {
          await release();
          report('Microphone processing unavailable: ' + String(error));
        }
      });
    }
    room.on(RoomEvent.LocalTrackPublished, sync);
    room.on(RoomEvent.LocalTrackUnpublished, sync);
    window.addEventListener(processingEvent, sync);
    sync();
    return () => {
      disposed = true;
      room.off(RoomEvent.LocalTrackPublished, sync);
      room.off(RoomEvent.LocalTrackUnpublished, sync);
      window.removeEventListener(processingEvent, sync);
      queue = queue.catch(() => {}).then(release);
    };
  }, [roomRef, status, report]);
}
