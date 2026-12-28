import React, { useEffect, useRef, useState } from 'react';
import { Maximize2 } from 'lucide-react';
import type { VoiceScreenShare } from './useVoiceRoom';

interface Props {
  share: VoiceScreenShare;
  focused: boolean;
  onFocus: () => void;
  audioControls?: React.ReactNode;
}

export const VoiceScreenShareTile: React.FC<Props> = ({ share, focused, onFocus, audioControls }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [resolution, setResolution] = useState('Waiting for video…');
  const [diagnostics, setDiagnostics] = useState('');
  const [fullHd, setFullHd] = useState(false);
  const [autoQuality, setAutoQuality] = useState(true);
  useEffect(() => {
    if (!share.publication) return;
    share.publication.setVideoDimensions(!focused ? { width: 640, height: 360 } : fullHd ? { width: 1920, height: 1080 } : { width: 1280, height: 720 });
  }, [focused, fullHd, share.publication]);

  useEffect(() => {
    const track = share.track;
    const video = videoRef.current;
    if (!track || !video) return;
    track.attach(video);
    void video.play().catch(() => {});
    return () => { track.detach(video); };
  }, [share.track]);

  useEffect(() => {
    const track = share.track;
    const video = videoRef.current;
    if (!track || !video) return;
    let previous: { time: number; total: number; dropped: number } | undefined;
    let low = false;
    let bad = 0;
    let goodMs = 0;
    let switched = performance.now();
    let stopped = false;
    let presentationMs: number | undefined;
    let frameCallback: number | undefined;
    if (import.meta.env.DEV && typeof video.requestVideoFrameCallback === 'function') {
      const onFrame: VideoFrameRequestCallback = (_now, metadata) => {
        presentationMs = typeof metadata.processingDuration === 'number' ? metadata.processingDuration * 1000 : undefined;
        frameCallback = video.requestVideoFrameCallback(onFrame);
      };
      frameCallback = video.requestVideoFrameCallback(onFrame);
    }
    let timer: number;
    const sample = async () => {
      if (stopped) return;
      const now = performance.now();
      const quality = video.getVideoPlaybackQuality();
      const elapsed = previous ? now - previous.time : 0;
      const total = previous ? quality.totalVideoFrames - previous.total : 0;
      const dropped = previous ? quality.droppedVideoFrames - previous.dropped : 0;
      const fps = elapsed > 0 ? Math.max(0, (total - dropped) * 1000 / elapsed) : 0;
      const valid = elapsed > 0 && total > 0 && dropped >= 0;
      previous = { time: now, total: quality.totalVideoFrames, dropped: quality.droppedVideoFrames };
      if (video.videoWidth) setResolution(`${video.videoWidth}×${video.videoHeight} · ${fps.toFixed(1)} FPS`);
      if (autoQuality && focused && share.publication && valid) {
        bad = dropped / total > 0.05 || fps < 27 ? bad + 1 : 0;
        goodMs = fps >= 29 && dropped / total <= 0.05 ? goodMs + elapsed : 0;
        if (!low && bad >= 2 && now - switched >= 5000) {
          share.publication.setVideoDimensions({ width: 640, height: 360 });
          low = true;
          switched = now;
          goodMs = 0;
        } else if (low && goodMs >= 10000 && now - switched >= 5000) {
          share.publication.setVideoDimensions(fullHd ? { width: 1920, height: 1080 } : { width: 1280, height: 720 });
          low = false;
          switched = now;
          bad = 0;
        }
      }
      if (import.meta.env.DEV) {
        let rtcText = '';
        const report = await track.getRTCStatsReport().catch(() => undefined);
        report?.forEach(stat => {
          if (stat.type === 'inbound-rtp' && typeof stat.framesDecoded === 'number') {
            const decodeMs = typeof stat.totalDecodeTime === 'number' && stat.framesDecoded > 0 ? (stat.totalDecodeTime * 1000 / stat.framesDecoded).toFixed(1) : '—';
            rtcText = `RX ${stat.framesReceived ?? '—'} · decoded ${stat.framesDecoded} · loss ${stat.packetsLost ?? '—'} · jitter ${typeof stat.jitter === 'number' ? (stat.jitter * 1000).toFixed(1) : '—'} ms · decode ${decodeMs} ms · processing ${presentationMs?.toFixed(1) ?? '—'} ms · hardware decoder ${typeof stat.powerEfficientDecoder === 'boolean' ? String(stat.powerEfficientDecoder) : 'unknown'}`;
          }
        });
        if (!stopped) setDiagnostics(`Target 30 FPS · dropped ${quality.droppedVideoFrames} · requested ${focused && !low ? 'high' : 'low'} · stream audio ${share.hasAudio ? 'on' : 'off'}${rtcText ? ' · ' + rtcText : ''}`);
      }
      if (!stopped) timer = window.setTimeout(() => void sample(), 3000);
    };
    timer = window.setTimeout(() => void sample(), 3000);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      if (frameCallback !== undefined) video.cancelVideoFrameCallback(frameCallback);
    };
  }, [share.track, share.publication, share.hasAudio, focused, fullHd, autoQuality]);

  return <div className={`voice-share-card${focused ? ' voice-focus-main' : ''}`}>
    <button type="button" className={`voice-share-tile ${focused ? 'voice-share-tile-focused' : ''}`} onClick={onFocus} aria-label={`Focus ${share.name}'s screen`}>
      {share.isLocal || !share.track ? <div className="voice-share-placeholder"><Maximize2 size={25}/><span>{share.isLocal ? 'Your screen is being shared' : 'Connecting to screen…'}</span></div> : <video ref={videoRef} muted playsInline autoPlay style={{ transform: 'translateZ(0)' }} />}
      <span className="voice-share-live">LIVE</span>
      <span className="voice-share-caption"><b>{share.name}{share.isLocal ? ' (you)' : ''}</b><small>{share.isLocal ? 'Screen share' : resolution}</small></span>
    </button>
    {audioControls}
    {focused && !share.isLocal && <label className="text-xs"><input type="checkbox" checked={fullHd} onChange={event => setFullHd(event.target.checked)} /> Full HD playback</label>}
    {focused && !share.isLocal && <label className="text-xs"><input type="checkbox" checked={autoQuality} onChange={event => {
      setAutoQuality(event.target.checked);
      if (!event.target.checked) share.publication?.setVideoDimensions(fullHd ? { width: 1920, height: 1080 } : { width: 1280, height: 720 });
    }} /> Auto quality</label>}
    {import.meta.env.DEV && focused && diagnostics && <details className="text-xs"><summary>Stream diagnostics</summary>{diagnostics}</details>}
  </div>;
};
