# GCC Music Streaming Research

**Reviewed:** 2026-12-26  
**Goal:** Assess Spotube, Swing Music, and Navidrome as references or integration options for a Spotify-style music experience inside GCC.

## Executive summary

These projects can help GCC build a polished music player, but they do not provide GCC with a licensed, universal catalog of commercial music. Swing Music and Navidrome are self-hosted servers for a user's own music files. Spotube is a plugin-based client that can use community or custom music-source plugins. The repository licenses apply to their software; they do not grant rights to recordings, compositions, metadata, or streams supplied by third-party sources.

**Recommended direction:** build a GCC music-player experience around the Navidrome/OpenSubsonic API as an optional provider, and support local files as a separate provider. Keep GCC's UI and playback controls native to the app. Do not embed or copy a complete third-party app until its license obligations and maintenance cost have been reviewed.

## Project comparison

| Project | What it provides | Music source | Integration potential | License shown by repository | GCC fit |
|---|---|---|---|---|---|
| [Spotube](https://github.com/team-spotube/spotube) | Cross-platform music client with a plugin architecture for metadata, playlists, and audio sources | Depends on the selected plugin/service; it is not itself a licensed universal catalog | Useful product and plugin-design reference. A direct integration would require adapting its Kotlin/Compose architecture or maintaining a separate app/process. | AGPL-3.0-or-later | Low as an embedded GCC component; potentially useful as a reference after source and license review. |
| [Swing Music](https://github.com/swingmx/swingmusic) | Self-hosted music server/player with library scanning, metadata normalization, mixes, collections, and multi-user support | User-provided local audio files | Could be run as a separate local server and opened in a web view/browser. The repository does not document a standard client API comparable to Subsonic; inspect and validate before depending on private endpoints. | AGPL-3.0 | Medium as a standalone personal-library option; less clear as a first-party GCC integration. |
| [Navidrome](https://github.com/navidrome/navidrome) | Self-hosted music server with web UI, multi-user libraries, playlists, streaming, and format handling | User-provided local audio files | Implements Subsonic 1.16.1 and OpenSubsonic APIs, giving GCC a documented protocol for library browsing, playlists, and streaming. | GPL-3.0 | High as an optional provider that GCC can connect to without replacing its UI. |

The descriptions and licenses above come from each project's repository and official documentation. Check the exact release and license text again before shipping a dependency because repository branches and terms can change.

## Findings

### Spotube

Spotube describes itself as a cross-platform, plugin-powered music app. Its README says plugins can supply music metadata, playlists, and audio sources, and identifies the project as AGPL-3.0-or-later. This is an app architecture, not a grant to use whatever catalog a plugin can reach. Each plugin and source has its own technical and usage conditions. A plugin working today is not a stable service contract or proof that GCC may rehost its streams.

GCC is a React/TypeScript and Tauri app, while Spotube is built with Compose Multiplatform. Porting the full application would be a major rewrite or a separately maintained runtime. Reusing its ideas (provider interfaces, queue model, playback state) is more practical than embedding the full project.

Sources: [Spotube repository](https://github.com/team-spotube/spotube), [Spotube README](https://github.com/team-spotube/spotube/blob/master/README.md), [Spotube license](https://github.com/team-spotube/spotube/blob/master/LICENSE).

### Swing Music

Swing Music describes itself as a self-hosted server/player for local audio files. Its README advertises a browser UI, normalized library metadata, mixes, collections, statistics, and multi-user support. It is written as a separate Python server application and uses AGPL-3.0.

This is a strong example of a self-hosted personal music service. It could be run separately and launched from GCC. If GCC embeds its UI or relies on internal/private server endpoints, that creates coupling to a second product and potentially to endpoints that are not a supported integration contract. A proof of concept should first establish whether Swing offers a supported API suitable for an external GCC client.

Sources: [Swing Music repository](https://github.com/swingmx/swingmusic), [Swing Music README](https://github.com/swingmx/swingmusic#readme), [Swing Music license](https://github.com/swingmx/swingmusic/blob/master/LICENSE).

### Navidrome

Navidrome is a self-hosted server for a user's music collection. Its official overview describes library scanning, browser playback, multi-user libraries, and a Subsonic-compatible server mode. The developer documentation specifies Subsonic API 1.16.1 and OpenSubsonic extensions, with JSON responses supported. Its repository identifies the project as GPL-3.0.

This API is the clearest integration seam for GCC. GCC could be an OpenSubsonic client while Navidrome stays an optional separately installed server. The user supplies the server address and credentials; GCC can browse artists, albums, tracks, and playlists and stream audio from that server. Navidrome API keys can be revoked by the user. GCC should store credentials using an operating-system secure credential store, not browser local storage.

Sources: [Navidrome overview](https://www.navidrome.org/docs/overview/), [Subsonic and OpenSubsonic API](https://www.navidrome.org/docs/developers/subsonic-api/), [configuration options](https://www.navidrome.org/docs/usage/configuration/options/), [Navidrome repository](https://github.com/navidrome/navidrome), [Navidrome license](https://github.com/navidrome/navidrome/blob/master/LICENSE).

## What this means for GCC

### What can be free

- GCC's player code and a Navidrome server can be used without a per-song catalog fee, subject to their software licenses and the user's setup.
- A user can stream their own library from the same PC, a home server, or a NAS.
- Local playback can work without a server by letting the user select folders and play files they have access to.
- Public-domain or permissively licensed recordings can be offered as a catalog only when the specific recording and composition licenses allow the intended use and redistribution.

### What these projects do not solve

- They do not grant GCC a right to host, repackage, or redistribute Spotify's catalog or other commercial recordings.
- They do not guarantee every language, artist, or track. With a personal library, availability is determined by what the user has. With a remote service, availability is determined by that provider.
- They do not make third-party audio-source plugins into an authorized GCC streaming source. GCC would need to evaluate each provider's API terms, source reliability, and rights.
- Self-hosting can still have costs: storage, a machine that stays available, backups, networking, and possibly remote hosting or bandwidth.

## License and distribution considerations

Spotube and Swing Music publish AGPL licenses; Navidrome publishes GPL-3.0. Open-source does not mean public-domain or obligation-free. Modifying and distributing these programs, combining their code into GCC, or offering a modified network service can trigger source-availability and notice requirements. The exact obligations depend on how GCC uses and ships the software.

Before bundling source or binaries into GCC's signed installer, have the dependency plan checked against each project's license and GCC's private-source distribution goals. Keeping Navidrome as a separately installed server and implementing a client for its documented API is a lower-coupling technical option, but it is not a substitute for reviewing the license implications of any copied code or redistributed binaries.

## Suggested implementation plan

1. **Define the first release as a personal-library player.** Add a Music section to Audio Studio with a queue, play/pause, previous/next, seek, volume, cover art, and searchable library.
2. **Start with Navidrome as an optional provider.** Add a settings flow for a server URL, username, and API key; validate the server and supported OpenSubsonic extensions; implement artist/album/song browsing, search, playlists, stream playback, and error handling.
3. **Protect credentials.** Store the API key in the Windows credential store or an equivalent Tauri-secured store. Avoid logging secrets, placing them in URLs where avoidable, or persisting them in localStorage.
4. **Add local-folder playback as another provider.** Let the user explicitly select allowed folders; scan file metadata; persist library index and playlists locally; do not upload files.
5. **Keep service-specific integrations separate.** If Spotify or Apple Music is added later, use official supported APIs/SDKs and account authorization. Do not route around their access controls or extract audio from unofficial sources.
6. **Validate real use.** Test local Navidrome, LAN/NAS Navidrome, a revoked API key, unavailable server, large libraries, Unicode and non-Latin metadata, seek/range playback, and audio-device changes.

## Decision

Proceed with a small Navidrome/OpenSubsonic client proof of concept and a local-file playback design. Do not fork Spotube or Swing Music into GCC at this stage. Reassess Spotify/Apple Music integrations separately because they provide commercial catalogs under provider-specific authorization and playback rules.

## References

- [Spotube GitHub repository](https://github.com/team-spotube/spotube)
- [Spotube README](https://github.com/team-spotube/spotube/blob/master/README.md)
- [Spotube AGPL-3.0-or-later license](https://github.com/team-spotube/spotube/blob/master/LICENSE)
- [Swing Music GitHub repository](https://github.com/swingmx/swingmusic)
- [Swing Music README](https://github.com/swingmx/swingmusic#readme)
- [Swing Music AGPLv3 license](https://github.com/swingmx/swingmusic/blob/master/LICENSE)
- [Navidrome GitHub repository](https://github.com/navidrome/navidrome)
- [Navidrome overview](https://www.navidrome.org/docs/overview/)
- [Navidrome Subsonic/OpenSubsonic API](https://www.navidrome.org/docs/developers/subsonic-api/)
- [Navidrome configuration options](https://www.navidrome.org/docs/usage/configuration/options/)
- [Navidrome GPL-3.0 license](https://github.com/navidrome/navidrome/blob/master/LICENSE)
