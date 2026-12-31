import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { AudioLines } from 'lucide-react';
import { readAudioPreferences } from '../../services/audioPreferences';
import { VoiceMicMeter } from './VoiceMicMeter';
import type { useVoiceRoom } from './useVoiceRoom';

type MicSettings = Pick<ReturnType<typeof useVoiceRoom>,
  'noiseSuppression' | 'noiseSuppressionSupported' | 'noiseSuppressionPending' |
  'noiseSuppressionError' | 'setNoiseSuppression' | 'getActiveMicrophone'>;

function MicPanel({ voice, id, speaking }: { voice: MicSettings; id: string; speaking: boolean }) {
  const [test, setTest] = useState<'idle' | 'starting' | 'active'>('idle');
  const [error, setError] = useState('');
  const testStream = useRef<MediaStream | null>(null);
  const request = useRef(0);

  const stop = useCallback(() => {
    request.current++;
    testStream.current?.getTracks().forEach(track => track.stop());
    testStream.current = null;
  }, []);

  useEffect(() => () => stop(), [stop]);

  const getTestTrack = useCallback(() => {
    return testStream.current?.getAudioTracks()[0] ?? voice.getActiveMicrophone();
  }, [voice.getActiveMicrophone]);

  const toggleTest = async () => {
    if (test !== 'idle') {
      stop();
      setTest('idle');
      return;
    }
    setError('');
    if (voice.getActiveMicrophone()) {
      setTest('active');
      return;
    }
    const attempt = ++request.current;
    setTest('starting');
    try {
      const { input, noiseSuppression } = readAudioPreferences();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { noiseSuppression, ...(input ? { deviceId: { exact: input } } : {}) },
      });
      if (request.current !== attempt) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      testStream.current = stream;
      setTest('active');
    } catch {
      if (request.current === attempt) {
        setError('Could not open the microphone. Check permissions and the selected device.');
        setTest('idle');
      }
    }
  };

  const toggleSuppression = async (enabled: boolean) => {
    setError('');
    const privateTrack = testStream.current?.getAudioTracks()[0];
    await voice.setNoiseSuppression(enabled);
    if (privateTrack?.readyState === 'live') {
      try {
        await privateTrack.applyConstraints({ ...privateTrack.getConstraints(), noiseSuppression: enabled });
      } catch {
        if (privateTrack.readyState === 'live') setError('Restart the mic test to apply the new setting.');
      }
    }
  };

  return <section id={id} className="voice-mic-panel" aria-label="Microphone controls">
    <label className="voice-mic-switch-row">
      <span>Noise suppression</span>
      <input type="checkbox" role="switch" checked={voice.noiseSuppression}
        disabled={!voice.noiseSuppressionSupported || voice.noiseSuppressionPending || test === 'starting'}
        title={voice.noiseSuppressionSupported ? undefined : 'Noise suppression unavailable'}
        onChange={event => void toggleSuppression(event.target.checked)} />
    </label>
    <strong>Mic test</strong>
    <div className="voice-mic-test-row">
      <button type="button" disabled={test === 'starting'} onClick={() => void toggleTest()}>
        {test === 'starting' ? 'Starting…' : test === 'active' ? 'Stop' : 'Test'}
      </button>
      <VoiceMicMeter enabled={test === 'active'} speaking={speaking} getActiveMicrophone={getTestTrack} />
    </div>
    {(error || voice.noiseSuppressionError) && <p role="status">{error || voice.noiseSuppressionError}</p>}
  </section>;
}

export function VoiceMicControls({ voice, speaking }: { voice: MicSettings; speaking: boolean }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && !anchor.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  return <div className="voice-noise-control" ref={anchor}>
    <button type="button" ref={trigger}
      className={voice.noiseSuppressionSupported && voice.noiseSuppression ? 'voice-sharing-active' : ''}
      aria-label="Microphone controls" aria-expanded={open} aria-controls={open ? id : undefined}
      title="Microphone controls" onClick={() => setOpen(value => !value)}><AudioLines size={18} /></button>
    {open && <MicPanel voice={voice} id={id} speaking={speaking} />}
  </div>;
}
