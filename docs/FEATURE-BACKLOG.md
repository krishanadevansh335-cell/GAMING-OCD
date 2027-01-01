# ONYX feature backlog

These ideas extend the [development roadmap](ROADMAP.md). The reference column records the inspiration supplied for each idea. Scope and integration work remain subject to implementation and verification.

| Feature | Reference | Suggested owner | Scope |
| --- | --- | --- | --- |
| Gaming year recap | Steam Replay | Home / Library | Summarize locally recorded playtime and sessions by year. Show coverage when history is incomplete. |
| Achievements dashboard | Xbox | Library | Display achievements from supported, authorized sources. Clearly identify unavailable data. |
| Game session timeline | Playnite | Library / Pulse | Present recorded launches, durations and available performance samples chronologically. |
| Custom themes and plugins | Decky Loader | Core / Home | Extend existing appearance settings. Design a permission-based plugin interface before allowing third-party code. |
| Gaming overlay | Xbox Game Bar | Pulse / Social | Extend the existing desktop performance HUD with supported controls and test windowed and fullscreen behavior. |
| Screenshot gallery | Steam | Replay | Browse, organize and open locally captured screenshots with clear storage controls. |
| Game update tracking | Store launchers | Library | Report update status where supported by the store adapter and link to the official launcher for updates. |

## Existing foundations

- Appearance preferences and adaptive typography already exist in Settings.
- The performance HUD uses a separate transparent desktop window. Exclusive fullscreen can hide it.
- Session history and performance records provide a starting point for timelines and recaps.
- Replay handles recording and clips. A dedicated screenshot gallery and unified achievements dashboard have not been confirmed.
- Store adapters provide discovery and launch integration. Update status availability varies by store.

See the [module directory](modules/README.md) for source ownership.
