# Nuclear architecture

Reference: https://github.com/nukeop/nuclear
Commit: 3641366fd9cdee7f6fbaa94ea418eb4c02a53a64
Package version: 0.0.10. Repository license: AGPL-3.0.

## Playback flow

- `packages/player/src/services/streamResolution/streamResolution.ts` cancels superseded resolution and delegates candidate selection to `itemStreamResolver.ts`.
- `audioSource.ts` constructs the source; `startPlayback` updates playback state.
- `packages/player/src/components/SoundProvider.tsx` connects the hifi Sound component to sound state and playback-manager callbacks for time, completion and failure.
- Queue state lives under `packages/player/src/stores/queue`; plugin-facing types are in `packages/plugin-sdk/src/types/queue.ts` and `playback.ts`.

Adopt cancellation and separation of resolution from playback. No Nuclear code is bundled. Runtime CPU, memory and buffer sizes were not measured.
