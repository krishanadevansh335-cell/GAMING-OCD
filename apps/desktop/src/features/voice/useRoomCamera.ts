import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { createLocalVideoTrack, LocalVideoTrack, Room, RoomEvent, Track, type RemoteVideoTrack } from 'livekit-client';

export interface CameraFeed { identity: string; name: string; local: boolean; track: LocalVideoTrack | RemoteVideoTrack }

export function useRoomCamera(roomRef: RefObject<Room | null>, status: string) {
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraPending, setCameraPending] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameraFeeds, setCameraFeeds] = useState<CameraFeed[]>([]);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [deviceId, setDeviceId] = useState('');
  const [quality, setQuality] = useState<'360p' | '720p'>('720p');
  const local = useRef<LocalVideoTrack | null>(null);
  const generation = useRef(0);
  const busy = useRef(false);

  const stopCamera = useCallback(() => {
    generation.current++;
    const track = local.current;
    local.current = null;
    if (track) {
      // Stop capture immediately, even if unpublishing takes time.
      track.stop();
      const room = roomRef.current;
      if (room) void room.localParticipant.unpublishTrack(track, true).catch(() => {});
    }
    busy.current = false;
    setCameraOn(false);
    setCameraPending(false);
  }, [roomRef]);

  const refreshDevices = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setCameras(devices.filter(device => device.kind === 'videoinput'));
    } catch { setCameraError('Camera devices could not be listed.'); }
  }, []);

  const toggleCamera = useCallback(async () => {
    if (local.current) { stopCamera(); return; }
    const room = roomRef.current;
    if (!room || room.state !== 'connected' || busy.current) return;
    const attempt = ++generation.current;
    busy.current = true;
    setCameraPending(true);
    setCameraError('');
    let track: LocalVideoTrack | undefined;
    let stage: 'capture' | 'publish' = 'capture';
    try {
      track = await createLocalVideoTrack({
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        resolution: quality === '720p' ? { width: 1280, height: 720, frameRate: 30 } : { width: 640, height: 360, frameRate: 30 },
      });
      if (attempt !== generation.current || roomRef.current !== room || room.state !== 'connected') { track.stop(); return; }
      local.current = track;
      stage = 'publish';
      await room.localParticipant.publishTrack(track, { source: Track.Source.Camera });
      if (attempt !== generation.current || roomRef.current !== room || room.state !== 'connected') {
        track.stop();
        await room.localParticipant.unpublishTrack(track, true).catch(() => {});
        return;
      }
      setCameraOn(true);
      void refreshDevices();
      track.mediaStreamTrack.addEventListener('ended', () => {
        if (local.current === track) { stopCamera(); setCameraError('Camera disconnected. Select a camera and turn it on again.'); }
      }, { once: true });
    } catch (error) {
      track?.stop();
      if (track) await room.localParticipant.unpublishTrack(track, true).catch(() => {});
      if (attempt === generation.current) {
        local.current = null;
        const name = error instanceof Error ? error.name : '';
        if (stage === 'publish') {
          const detail = error instanceof Error && error.message ? ` (${error.message})` : '';
          setCameraError(`Camera opened, but LiveKit could not publish it${detail}. Check that the voice service issues camera-enabled tokens and reconnect after updating it.`);
        } else {
          setCameraError(name === 'NotAllowedError' || name === 'PermissionDeniedError'
            ? 'Camera permission denied. Check Windows camera privacy settings.'
            : name === 'NotFoundError' || name === 'OverconstrainedError'
              ? 'Camera unavailable. Select another camera or try 360p.'
              : name === 'NotReadableError' || name === 'TrackStartError'
                ? 'Camera could not be opened. Close other camera apps and check the device.'
                : 'Camera capture failed. Check the device and Windows camera permissions.');
        }
      }
    } finally {
      if (attempt === generation.current) { busy.current = false; setCameraPending(false); }
    }
  }, [deviceId, quality, refreshDevices, roomRef, stopCamera]);

  useEffect(() => {
    const room = roomRef.current;
    if (!room || status !== 'connected') {
      stopCamera();
      setCameraFeeds([]);
      return;
    }
    const sync = () => {
      const feeds: CameraFeed[] = [];
      const collect = (participant: typeof room.localParticipant | ReturnType<typeof room.remoteParticipants.get>, isLocal: boolean) => {
        if (!participant) return;
        const pub = participant.getTrackPublication(Track.Source.Camera);
        const track = pub?.videoTrack;
        if (track && !pub?.isMuted && (track instanceof LocalVideoTrack || !isLocal)) {
          feeds.push({ identity: participant.identity, name: participant.name || participant.identity, local: isLocal, track: track as LocalVideoTrack | RemoteVideoTrack });
        }
      };
      collect(room.localParticipant, true);
      for (const participant of room.remoteParticipants.values()) collect(participant, false);
      setCameraFeeds(feeds);
    };
    const stop = () => { stopCamera(); setCameraFeeds([]); };
    room.on(RoomEvent.Reconnecting, stop);
    room.on(RoomEvent.Disconnected, stop);
    room.on(RoomEvent.TrackSubscribed, sync);
    room.on(RoomEvent.TrackUnsubscribed, sync);
    room.on(RoomEvent.TrackMuted, sync);
    room.on(RoomEvent.TrackUnmuted, sync);
    room.on(RoomEvent.LocalTrackPublished, sync);
    const localUnpublished = (publication: { track?: unknown }) => {
      if (local.current && publication.track === local.current) stopCamera();
      sync();
    };
    room.on(RoomEvent.LocalTrackUnpublished, localUnpublished);
    room.on(RoomEvent.ParticipantDisconnected, sync);
    sync();
    return () => {
      room.off(RoomEvent.Reconnecting, stop);
      room.off(RoomEvent.Disconnected, stop);
      room.off(RoomEvent.TrackSubscribed, sync);
      room.off(RoomEvent.TrackUnsubscribed, sync);
      room.off(RoomEvent.TrackMuted, sync);
      room.off(RoomEvent.TrackUnmuted, sync);
      room.off(RoomEvent.LocalTrackPublished, sync);
      room.off(RoomEvent.LocalTrackUnpublished, localUnpublished);
      room.off(RoomEvent.ParticipantDisconnected, sync);
      stopCamera();
    };
  }, [roomRef, status, stopCamera]);

  useEffect(() => {
    const media = navigator.mediaDevices;
    const changed = () => {
      if (!local.current) return;
      void refreshDevices();
      if (local.current.mediaStreamTrack.readyState !== 'live') stopCamera();
    };
    media?.addEventListener('devicechange', changed);
    return () => media?.removeEventListener('devicechange', changed);
  }, [refreshDevices, stopCamera]);

  return { cameraOn, cameraPending, cameraError, cameraFeeds, cameras, deviceId, setDeviceId, quality, setQuality, toggleCamera, stopCamera, refreshDevices };
}
