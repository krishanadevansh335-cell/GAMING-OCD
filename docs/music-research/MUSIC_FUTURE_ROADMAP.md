# Music Future Roadmap

1. **System Media Controls:** Windows SMTC and Linux MPRIS adapters are implemented. Verify on Bazzite and with physical media keys.
2. **External Media Control Mode:** Explicit discovery and control are implemented. Verify with additional desktop players.
3. **Additional Authorized Providers:** Jellyfin, authorized Internet Radio streams, official Spotify OAuth / Web Playback SDK.
4. **Audio Polish:** Gapless playback & optional crossfade after profiling live RSS/CPU.
5. **Voice Coexistence:** Automatic music ducking when `VoiceStudio` reports active speaking (wire via `useVoiceControllerContext` speaking state + `music_native_control("volume", ...)`).
6. **Hardware Profiling Pass:** Measure real release-build incremental RSS, CPU%, startup latency, and PresentMon FPS delta across MP3, FLAC, 10,000-track scan, and concurrent gaming.
