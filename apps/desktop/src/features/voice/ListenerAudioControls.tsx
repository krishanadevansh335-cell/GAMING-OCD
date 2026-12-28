import { Volume2, VolumeX } from 'lucide-react';
import type { ListenerAudioKind, ListenerAudioLevel } from './listenerAudio';

interface Props {
  kind: ListenerAudioKind;
  name: string;
  level: ListenerAudioLevel;
  change: (value: Partial<ListenerAudioLevel>) => void;
}

export function ListenerAudioControls({ kind, name, level, change }: Props) {
  const volumeLabel = kind === 'voice' ? 'Voice volume' : 'Stream volume';
  const muteLabel = kind === 'voice' ? 'Mute for me' : 'Mute stream';
  return <div className="listener-audio-controls">
    <label>
      <span>{volumeLabel} <output>{level.volume}%</output></span>
      <input type="range" min={0} max={100} value={level.volume}
        aria-label={`${volumeLabel} for ${name}`} aria-valuetext={`${level.volume}%`}
        onChange={event => change({ volume: Number(event.target.value) })} />
    </label>
    <button type="button" aria-label={`${muteLabel}: ${name}`} aria-pressed={level.muted}
      onClick={() => change({ muted: !level.muted })}>
      {level.muted ? <VolumeX size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
      {muteLabel}
    </button>
  </div>;
}
