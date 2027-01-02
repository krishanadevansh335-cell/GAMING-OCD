# Audio engine comparison

| Category | Nuclear | Mystify | ONYX |
|---|---|---|---|
| Output | hifi Sound interface | CPAL | rodio over CPAL |
| Decode | hifi source abstraction | Symphonia and specialized decoders | rodio with Symphonia |
| Buffering | source-dependent | native audio module | streaming decoder; backend-managed buffers |
| Threads | runtime and WebView dependent | native engine and output | lazy worker plus CPAL output |
| Providers | stream resolution and plugins | native loader | local and authorized Navidrome |
| Queue | queue store | QueueModel | existing Zustand queue |
| Metadata | provider models | native modules | Lofty and SQLite |
| Artwork | application services | application cache | on-demand local image capped at 1.5 MB |
| Licensing | AGPL-3.0 | MIT with third-party notices | independently implemented |
| Platforms | desktop Tauri | Windows-focused native application | Windows first; Linux unverified |

These are source observations. No comparative performance measurements are available.
