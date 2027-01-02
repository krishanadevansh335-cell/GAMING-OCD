# Performance benchmarks

## Measured Windows debug baseline

The running Tauri debug application, with Music Player open and no track playing, was sampled for 5.03 seconds. The process tree included the app and its WebView children.

| Metric | Result |
| --- | --- |
| Processes | 8 |
| Summed working set | 567.8 MiB |
| Summed private bytes | 613.3 MiB |
| Threads | 196 |
| CPU time during sample | 0.328 seconds |
| CPU, one-core equivalent | 6.52% |

These are whole-application debug figures, including WebView processes. Working sets can double-count shared pages. The sample does not isolate music overhead and cannot establish release performance or gaming impact.

## Unmeasured targets

No controlled before/after, release, active playback, peak allocation or game FPS comparison has been collected. All incremental performance targets remain unverified.

Measure release builds with identical settings and local test files, recording process tree working set, private bytes, CPU time and thread count over fixed intervals. Compare disabled, idle, MP3, FLAC, authorized stream, 10,000 tracks, game load, voice load, minimized playback and repeated track changes. Include hardware, OS, sample duration and test procedure with each result.

No reference application was built or profiled. Do not infer target compliance from the architecture.
