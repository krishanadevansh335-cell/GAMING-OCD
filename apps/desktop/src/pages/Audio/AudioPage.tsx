import React, { useEffect, useRef, useState } from 'react';
import { Mic, RefreshCw, Volume2 } from 'lucide-react';
import { LiveKitRoomPanel, type LiveKitRoomPanelProps } from './LiveKitRoomPanel';
import { PushToTalkSettings } from '../../features/voice/PushToTalkSettings';

type SinkAudio = HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };

export const AudioPage: React.FC<LiveKitRoomPanelProps> = (roomProps) => {
  const { voice } = roomProps;
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const { input, output } = voice.audioDevices;
  const { reconcileAudioDevices } = voice;
  const [level, setLevel] = useState(0);
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState('');
  const cleanup = useRef<() => void>(() => {});

  const refresh = React.useCallback(async () => {
    if (!navigator.mediaDevices) { setMessage('Audio device access is unavailable in this environment.'); return; }
    try {
      const available = await navigator.mediaDevices.enumerateDevices();
      setDevices(available);
      void reconcileAudioDevices(available);
    }
    catch (error) { setMessage(String(error)); }
  }, [reconcileAudioDevices]);

  useEffect(() => {
    void refresh();
    const media = navigator.mediaDevices;
    media?.addEventListener('devicechange', refresh);
    return () => { media?.removeEventListener('devicechange', refresh); cleanup.current(); };
  }, [refresh]);

  async function enableDevices() {
    setMessage('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach(track => track.stop());
      await refresh();
      setMessage('Microphone permission granted. Device names are available where supported.');
    } catch (error) { setMessage(`Microphone permission failed: ${String(error)}`); }
  }

  async function startMic() {
    setMessage('');
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { noiseSuppression: voice.noiseSuppression, ...(input ? { deviceId: { exact: input } } : {}) },
      });
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let frame = 0;
      let lastUpdate = 0;
      const measure = (time = 0) => {
        if (time - lastUpdate < 100) { frame = requestAnimationFrame(measure); return; }
        lastUpdate = time;
        analyser.getByteTimeDomainData(samples);
        const rms = Math.sqrt(samples.reduce((sum, sample) => sum + ((sample - 128) / 128) ** 2, 0) / samples.length);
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
      setMessage(`Microphone test failed: ${String(error)}`);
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
      setMessage(`Speaker test failed: ${String(error)}`);
    }
  }

  const deviceOptions = (kind: MediaDeviceKind) => devices.filter(device => device.kind === kind && device.deviceId && device.deviceId !== 'default');
  return (
    <div className="gcc-content-page gcc-audio-page">
      <header className="gcc-page-header">
        <h2 className="text-2xl font-bold text-white">Audio devices</h2>
        <p className="mt-1 text-sm text-neutral-400">Check microphone levels and test your audio output.</p>
      </header>
      {message && <p role="status" className="rounded-lg border border-neutral-700 bg-neutral-900 p-3 text-sm text-neutral-200">{message}</p>}
      {voice.audioDeviceNotice && <p role="status" className="rounded-lg border border-neutral-700 bg-neutral-900 p-3 text-sm text-neutral-200">{voice.audioDeviceNotice}</p>}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => void enableDevices()} className="rounded-lg bg-cyan-400 px-4 py-2 text-sm font-bold text-neutral-950">Enable device names</button>
        <button onClick={() => void refresh()} className="flex items-center gap-2 rounded-lg border border-neutral-700 px-4 py-2 text-sm"><RefreshCw className="h-4 w-4" /> Refresh</button>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900/50 p-5">
          <h3 className="flex items-center gap-2 font-bold text-white"><Mic className="h-5 w-5 text-cyan-400" /> Microphone</h3>
          <select aria-label="Voice microphone" value={input} disabled={testing}
            onChange={event => void voice.changeAudioDevice('input', event.target.value)}
            className="w-full rounded-lg border border-neutral-700 bg-neutral-950 p-2 text-sm">
            <option value="">System default</option>
            {input && !deviceOptions('audioinput').some(device => device.deviceId === input) && <option value={input}>Saved microphone</option>}
            {deviceOptions('audioinput').map((device, i) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${i + 1}`}</option>)}
          </select>
          <label className="flex items-center gap-2 text-sm text-white">
            <input type="checkbox" className="accent-emerald-500"
              checked={voice.noiseSuppression}
              disabled={!voice.noiseSuppressionSupported || voice.noiseSuppressionPending}
              onChange={event => void voice.setNoiseSuppression(event.target.checked)} />
            Microphone noise suppression
          </label>
          {!voice.noiseSuppressionSupported && <p className="text-sm text-neutral-400">Microphone noise suppression is unavailable in this environment.</p>}
          {voice.noiseSuppressionError && <p role="status" className="text-sm text-amber-300">{voice.noiseSuppressionError}</p>}
          <PushToTalkSettings settings={voice.talkSettings} changeSettings={voice.changeTalkSettings} setSetupOpen={voice.setTalkSetup} />
          <section className="space-y-2" aria-label="Voice sensitivity">
            <label className="block text-sm text-white">Voice sensitivity
              <select className="mt-1 w-full rounded-lg border border-neutral-700 bg-neutral-950 p-2"
                value={voice.sensitivity.mode} disabled={voice.talkSettings.mode === 'push-to-talk'}
                onChange={e => voice.changeSensitivity(e.target.value as typeof voice.sensitivity.mode, voice.sensitivity.db)}>
                <option value="continuous">Continuous (default)</option>
                <option value="automatic">Automatic threshold</option>
                <option value="manual">Manual threshold</option>
              </select>
            </label>
            <p className="text-sm text-neutral-400">Threshold modes transmit when microphone level exceeds the threshold. Lower dB values activate more easily.</p>
            {voice.sensitivity.mode === 'manual' && <label className="block text-sm">
              Threshold {voice.sensitivity.db} dB
              <input type="range" min="-60" max="-20" step="1" value={voice.sensitivity.db}
                onChange={e => voice.changeSensitivity('manual', Number(e.target.value))} />
            </label>}
            {voice.talkSettings.mode === 'activity' && voice.sensitivity.mode !== 'continuous' &&
              <p role="status" className="text-sm text-neutral-400">
                {voice.gateMeter.unavailable ? 'Microphone analysis unavailable.' :
                  voice.muted || voice.deafened ? 'Muted' : voice.status !== 'connected' ? 'Join a room to measure microphone level.' :
                  voice.gateMeter.open ? 'Voice detected' : 'Below activation threshold'}
                {' · '}Level {Math.round(voice.gateMeter.level)} dB / threshold {Math.round(voice.gateMeter.threshold)} dB
              </p>}
            {voice.sensitivity.mode !== 'continuous' && voice.status === 'connected' && voice.talkSettings.mode === 'activity' &&
              <div className="relative h-3 rounded bg-neutral-800" role="meter" aria-label="Voice activation level"
                aria-valuemin={-90} aria-valuemax={0} aria-valuenow={Math.round(voice.gateMeter.level)}>
                <div className="h-full rounded bg-emerald-400" style={{ width: ((voice.gateMeter.level + 90) / 90 * 100) + '%' }} />
                <span className="absolute top-0 h-full w-0.5 bg-white" style={{ left: ((voice.gateMeter.threshold + 90) / 90 * 100) + '%' }} />
              </div>}
            <button type="button" onClick={() => voice.changeSensitivity('continuous', -45)}>Reset sensitivity</button>
          </section>
          <div className="h-3 overflow-hidden rounded-full bg-neutral-800" role="meter" aria-label="Microphone level" aria-valuenow={Math.round(level)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-emerald-400" style={{ width: `${level}%` }} />
          </div>
          <button onClick={() => testing ? stopMic() : void startMic()} className="rounded-lg border border-cyan-700 px-4 py-2 text-sm text-cyan-300">
            {testing ? 'Stop microphone test' : 'Test microphone'}
          </button>
        </section>
        <section className="space-y-4 rounded-xl border border-neutral-800 bg-neutral-900/50 p-5">
          <h3 className="flex items-center gap-2 font-bold text-white"><Volume2 className="h-5 w-5 text-cyan-400" /> Speakers</h3>
          <select aria-label="Voice output" value={output} disabled={!voice.outputSelectionSupported}
            onChange={event => void voice.changeAudioDevice('output', event.target.value)}
            className="w-full rounded-lg border border-neutral-700 bg-neutral-950 p-2 text-sm">
            <option value="">System default</option>
            {output && !deviceOptions('audiooutput').some(device => device.deviceId === output) && <option value={output}>Saved speaker</option>}
            {deviceOptions('audiooutput').map((device, i) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Speaker ${i + 1}`}</option>)}
          </select>
          <button onClick={() => void testSpeaker()} className="rounded-lg border border-cyan-700 px-4 py-2 text-sm text-cyan-300">Play test tone</button>
          {!voice.outputSelectionSupported && <p className="text-xs text-neutral-400">This browser uses the system default speakers.</p>}
        </section>
      </div>
      <LiveKitRoomPanel {...roomProps} />
    </div>
  );
};
