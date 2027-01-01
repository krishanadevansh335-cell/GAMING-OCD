import React, { useEffect, useRef, useState } from 'react';
import { AudioLines, Circle, Disc3, Headphones, Mic, MicOff, RefreshCw, Volume2 } from 'lucide-react';

import { useVoiceControllerContext } from '../../features/voice/VoiceProvider';
import { VoiceStudio } from './VoiceStudio';

import { MusicPanel } from './MusicPanel';
import { AudioMixer } from './AudioMixer';
import { AudioProcessingPanel } from './AudioProcessingPanel';
import './AudioPage.css';

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

export const AudioPage: React.FC<{ onConnectAccount?: () => void }> = ({ onConnectAccount }) => {
  const [section, setSection] = useState<'voice' | 'music' | 'mixer' | 'processing'>('voice');
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const { voice } = useVoiceControllerContext();
  const { input, output } = voice.audioDevices;

  const [level, setLevel] = useState(0);
  const [testing, setTesting] = useState(false);
  const [startingTest, setStartingTest] = useState(false);
  const [message, setMessage] = useState('');
  const cleanup = useRef<() => void>(() => {});
  const testGeneration = useRef(0);



  async function refresh() {
    if (!navigator.mediaDevices?.enumerateDevices) {
      setMessage('Audio device access is unavailable in this environment.');
      return;
    }
    try {
      setDevices(await navigator.mediaDevices.enumerateDevices());
      setMessage('');
    } catch (error) {
      setMessage('Could not list audio devices: ' + String(error));
    }
  }

  useEffect(() => {
    void refresh();
    const media = navigator.mediaDevices;
    media?.addEventListener('devicechange', refresh);
    return () => {
      testGeneration.current++;
      media?.removeEventListener('devicechange', refresh);
      cleanup.current();
    };
  }, []);

  async function enableDevices() {
    setMessage('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage('Microphone access is unavailable in this environment.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      await refresh();
      setMessage('Microphone permission granted. Device names are available where supported.');
    } catch (error) {
      setMessage('Microphone permission failed: ' + String(error));
    }
  }

  async function startMic() {
    if (startingTest || testing) return;
    setMessage('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage('Microphone testing is unavailable in this environment.');
      return;
    }
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    const generation = ++testGeneration.current;
    setStartingTest(true);
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: input ? { deviceId: { exact: input } } : true,
      });
      if (generation !== testGeneration.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let frame = 0;
      let lastUpdate = 0;
      const measure = (time = 0) => {
        if (time - lastUpdate < 100) {
          frame = requestAnimationFrame(measure);
          return;
        }
        lastUpdate = time;
        analyser.getByteTimeDomainData(samples);
        const rms = Math.sqrt(
          samples.reduce((sum, sample) => sum + ((sample - 128) / 128) ** 2, 0) / samples.length,
        );
        setLevel(Math.min(100, rms * 300));
        frame = requestAnimationFrame(measure);
      };
      const activeStream = stream;
      const activeContext = context;
      cleanup.current = () => {
        cancelAnimationFrame(frame);
        activeStream.getTracks().forEach(track => track.stop());
        void activeContext.close();
      };
      setTesting(true);
      frame = requestAnimationFrame(measure);
      await refresh();
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop());
      if (context) void context.close();
      if (generation === testGeneration.current) setMessage('Microphone test failed: ' + String(error));
    } finally {
      if (generation === testGeneration.current) setStartingTest(false);
    }
  }

  function stopMic() {
    cleanup.current();
    cleanup.current = () => {};
    setTesting(false);
    setLevel(0);
  }

  async function testSpeaker() {
    setMessage('');
    let context: AudioContext | undefined;
    let player: SinkAudio | undefined;
    try {
      context = new AudioContext();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const destination = context.createMediaStreamDestination();
      oscillator.frequency.value = 440;
      gain.gain.value = 0.06;
      oscillator.connect(gain).connect(destination);
      player = new Audio() as SinkAudio;
      player.srcObject = destination.stream;
      if (output && output !== 'default') {
        if (!player.setSinkId) throw new Error('Output selection is unsupported in this desktop browser.');
        await player.setSinkId(output);
      }
      await context.resume();
      await player.play();
      oscillator.start();
      const activeContext = context;
      const activePlayer = player;
      setTimeout(() => {
        oscillator.stop();
        activePlayer.pause();
        destination.stream.getTracks().forEach(track => track.stop());
        void activeContext.close();
      }, 700);
    } catch (error) {
      player?.pause();
      if (context) void context.close();
      setMessage('Speaker test failed: ' + String(error));
    }
  }

  const deviceOptions = (kind: MediaDeviceKind) =>
    devices.filter(device => device.kind === kind && device.deviceId !== 'default');


  return (
    <div className="gcc-content-page gcc-audio-page">
      <header className="gcc-audio-header">
        <div>
          <p className="gcc-audio-eyebrow"><AudioLines size={15} /> GCC AUDIO STUDIO</p>
          <h1>Audio &amp; voice</h1>
          <p>Set up your devices, host or join a room, and manage the live call.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSection('voice')}
            className={`gcc-btn ${section === 'voice' ? 'gcc-btn-primary' : ''}`}
          >
            <Headphones size={14} /> Voice &amp; Devices
          </button>
          <button
            type="button"
            onClick={() => setSection('music')}
            className={`gcc-btn ${section === 'music' ? 'gcc-btn-primary' : ''}`}
          >
            <Disc3 size={14} /> Music Player
          </button>
          <button type="button" onClick={() => setSection('mixer')}
            className={`gcc-btn ${section === 'mixer' ? 'gcc-btn-primary' : ''}`}>
            <AudioLines size={14} /> System Mixer
          </button>
          <button type="button" onClick={() => setSection('processing')}
            className={`gcc-btn ${section === 'processing' ? 'gcc-btn-primary' : ''}`}>
            <AudioLines size={14} /> Processing
          </button>
          <div className={'gcc-audio-connection' + (voice.status === 'connected' ? ' is-connected' : '')} role="status">
            <Circle size={9} fill="currentColor" />
            <span>{voice.status === 'connected' ? 'Room connected' : voice.status === 'connecting' ? 'Connecting…' : 'Not in a room'}</span>
          </div>
        </div>
      </header>

      {section === 'processing' ? <AudioProcessingPanel /> : section === 'mixer' ? <AudioMixer /> : section === 'music' ? (
        <MusicPanel />
      ) : (
        <>
          {message && <p role="status" className="gcc-audio-message">{message}</p>}

      <VoiceStudio onConnectAccount={onConnectAccount} />
      <div className="gcc-audio-device-layout">
        <aside className="gcc-audio-device-panel" aria-labelledby="gcc-audio-devices-title">
          <div className="gcc-audio-panel-heading">
            <div>
              <p className="gcc-audio-section-kicker">YOUR SETUP</p>
              <h2 id="gcc-audio-devices-title">Audio devices</h2>
            </div>
            <button className="gcc-audio-icon-button" onClick={() => void refresh()} aria-label="Refresh audio devices" title="Refresh devices">
              <RefreshCw size={16} />
            </button>
          </div>
          <button className="gcc-audio-enable" onClick={() => void enableDevices()}>Enable device names</button>

          <section className="gcc-audio-device-control">
            <label htmlFor="gcc-audio-input"><span><Mic size={15} /> Microphone</span></label>
            <select id="gcc-audio-input" value={input} disabled={testing} onChange={event => {
              void voice.changeAudioDevice('input', event.target.value);
            }}>
              <option value="">System default</option>
              {input && !deviceOptions('audioinput').some(device => device.deviceId === input) && <option value={input}>Saved microphone (unavailable)</option>}
              {deviceOptions('audioinput').map((device, index) => (
                <option key={device.deviceId} value={device.deviceId}>{device.label || 'Microphone ' + (index + 1)}</option>
              ))}
            </select>
            <div className="gcc-audio-meter-row">
              <span>Input level</span><span>{Math.round(level)}%</span>
            </div>
            <div className="gcc-audio-meter" role="meter" aria-label="Microphone level" aria-valuenow={Math.round(level)} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: level + '%' }} />
            </div>
            <button className="gcc-audio-outline-button" disabled={startingTest} onClick={() => testing ? stopMic() : void startMic()}>
              {testing ? <MicOff size={15} /> : <Mic size={15} />}
              {testing ? 'Stop mic test' : 'Test microphone'}
            </button>
          </section>

          <section className="gcc-audio-device-control">
            <label htmlFor="gcc-audio-output"><span><Volume2 size={15} /> Speakers</span></label>
            <select id="gcc-audio-output" value={output} onChange={event => {
              void voice.changeAudioDevice('output', event.target.value);
            }}>
              <option value="">System default</option>
              {output && !deviceOptions('audiooutput').some(device => device.deviceId === output) && <option value={output}>Saved speaker (unavailable)</option>}
              {deviceOptions('audiooutput').map((device, index) => (
                <option key={device.deviceId} value={device.deviceId}>{device.label || 'Speaker ' + (index + 1)}</option>
              ))}
            </select>
            <button className="gcc-audio-outline-button" onClick={() => void testSpeaker()}>
              <Volume2 size={15} /> Play test tone
            </button>
            <p>Selections apply to tests and rooms you connect to next. Output switching depends on desktop browser support.</p>
          </section>

          <div className="gcc-audio-processing-note">
            <strong>Voice processing</strong>
            <span>Echo cancellation, noise suppression, and automatic gain are requested for room calls when supported by the runtime.</span>
          </div>
        </aside>
      </div>
        </>
      )}
    </div>
  );
};
