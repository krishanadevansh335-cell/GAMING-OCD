# Windows platform analysis

## Capability status

| Capability | GCC status | Safe direction |
|---|---|---|
| Installed library scan | Steam, Epic manifests, Heroic user config partial | Per-provider scan errors and stale installation state |
| Process launch | executable and Steam URI; Heroic/Epic scheme handoff | argument arrays, protocol handoff, no shell string construction |
| Process identity | watcher uses PID/executable candidates | require PID + creation time; never resume an unrelated reused PID |
| CPU/RAM | partial OS collector | timestamp/source, null on unavailable |
| GPU/FPS/temperature | incomplete | PresentMon documented integration plus vendor sensor interface; benchmark source and privilege |
| Audio | Core Audio endpoint listing | native APIs, no fake endpoints, capability report |
| Power/session | controls exist but auto Game Mode changes disabled | use named user-selected Windows power profile; capture prior value and recover transactionally |
| Recording | browser/Web APIs prototype | prove Windows capture and audio permissions before saying available |
| OS boot handoff | unavailable | do not write boot configuration until separately designed, reviewed and tested |

## Design rules

Keep a standard user process as the default. Ask for elevation only for a specific supported task and show its exact effect. Do not disable Defender, firewall, anti-cheat, audio, networking or Windows services. No memory cleaner should claim FPS gain. Use source-specific telemetry and capability states rather than zero/fallback values.
