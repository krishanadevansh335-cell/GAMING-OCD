# Music providers

Local files are indexed from explicitly selected folders. Native playback resolves IDs through the local database. Navidrome uses the existing authenticated OpenSubsonic client and loopback proxy. Credentials remain in the OS credential store. Remote playback currently uses WebView audio.

Spotify, Apple Music, YouTube Music, SoundCloud, Jellyfin and internet radio are not implemented. Any future adapter must use authorized interfaces and declare capabilities. Do not treat a planned provider as playable.
