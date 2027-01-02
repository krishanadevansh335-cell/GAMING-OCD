# Memory optimization

The native worker is created on first use. It waits for commands when idle or paused. Decoder and output resources are dropped on stop or track replacement. Artwork is read on demand and limited to 1.5 MB before base64 encoding. The existing WebView remains active for remote playback.

Metadata scans reuse records with unchanged modification timestamps. Scans are capped at 10,000 tracks per folder. SQLite is still opened per command and scans replace indexed rows transactionally. No persistent decoded audio buffer is allocated by ONYX code.

The 1 MB idle, 10 MB active and CPU targets remain unverified. CPAL, decoder, OS and WebView allocations require measurement.
