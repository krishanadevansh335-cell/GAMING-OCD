import { useEffect, useState } from 'react';

const segmentCount = 16;

interface Props {
  enabled: boolean;
  speaking: boolean;
  getActiveMicrophone: () => MediaStreamTrack | null;
}

export function VoiceMicMeter({ enabled, speaking, getActiveMicrophone }: Props) {
  const [segments, setSegments] = useState(0);

  useEffect(() => {
    setSegments(0);
    if (!enabled || typeof AudioContext === 'undefined') return;
    let context: AudioContext | undefined;
    let analyser: AnalyserNode | undefined;
    let source: MediaStreamAudioSourceNode | undefined;
    let currentTrack: MediaStreamTrack | null = null;
    const samples = new Float32Array(1024);

    const resume = () => {
      if (context?.state === 'suspended') void context.resume().catch(() => {});
    };
    const sample = () => {
      const track = getActiveMicrophone();
      if (track !== currentTrack) {
        source?.disconnect();
        source = undefined;
        currentTrack = track;
        if (track) {
          try {
            context ??= new AudioContext();
            if (!analyser) {
              analyser = context.createAnalyser();
              analyser.fftSize = samples.length;
            }
            source = context.createMediaStreamSource(new MediaStream([track]));
            source.connect(analyser);
            resume();
          } catch {
            source?.disconnect();
            source = undefined;
          }
        }
      }
      if (!source || !analyser || context?.state !== 'running') {
        setSegments(0);
        return;
      }
      analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
      const db = 20 * Math.log10(rms);
      const level = Math.max(0, Math.min(1, (db + 55) / 49));
      setSegments(Math.round(level * segmentCount));
    };

    sample();
    const timer = window.setInterval(sample, 60);
    // WebView2 can defer an audio context until the next user gesture.
    window.addEventListener('pointerdown', resume);
    window.addEventListener('keydown', resume);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
      source?.disconnect();
      analyser?.disconnect();
      if (context) void context.close().catch(() => {});
    };
  }, [enabled, getActiveMicrophone]);

  const level = enabled ? segments : 0;
  const status = !enabled ? 'Mic muted or disconnected' : speaking ? 'Voice detected' : 'Listening';

  return <div className="voice-mic-meter" role="meter" aria-label="Microphone level"
    aria-valuemin={0} aria-valuemax={segmentCount} aria-valuenow={level} aria-valuetext={status} title={status}>
    {Array.from({ length: segmentCount }, (_, index) => (
      <span key={index} aria-hidden="true" data-lit={index < level} data-speaking={enabled && speaking} />
    ))}
  </div>;
}
