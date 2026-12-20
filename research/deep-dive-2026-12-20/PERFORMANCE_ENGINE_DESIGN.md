# Performance engine design

## Layers

1. **Telemetry:** read-only metrics with value, unit, source, sampled-at, confidence/availability. CPU/RAM first; GPU/temperature/FPS only when a supported collector is available.
2. **Profiles:** explicit named user selection and declarative operations through OS APIs. Show proposed changes and exact rollback.
3. **Benchmarking:** repeated comparable runs, capture configuration and uncertainty, report median/percentile and no uplift if confidence is weak.
4. **Recovery:** atomic journal written before each side effect; record prior/applied values; verify changes; restore only values GCC changed; retain journal and expose failure.

Do not adopt ZeroHook's Defender exclusions, CFG changes, service/driver suppression, DLL hooks, interrupt affinity, or invasive registry operations. Do not copy RyTuneX's broad system debloat surface or memory-cleaner claims. Current GCC automatic freeze/power/priority changes are disabled pending recovery work.
