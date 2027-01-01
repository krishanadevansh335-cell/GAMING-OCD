# GAMING-OCD

**Gaming Operating Center & Director (GAMING-OCD)** is a cross-platform gaming control center engineered for dual-boot and hybrid gaming environments, specifically bridging **Windows** and **Bazzite Linux** (SteamOS-like distributions).

## ONYX module directory

Browse the [14 ONYX modules and their source files](docs/modules/README.md) on GitHub.

The desktop app uses React and TypeScript in `apps/desktop/src` and Tauri and Rust in `apps/desktop/src-tauri`. Shared Rust services live in `crates/`, operating-system adapters in `platform/`, and hosted services in `services/`.

The module directory maps features to their existing files. Shared code can appear under multiple modules. ONYX Remote is planned and has no dedicated implementation mapped yet.

## Development roadmap

See the [12-phase roadmap](docs/ROADMAP.md) for priorities and acceptance checks.

## Getting Started

### Game Launcher

The desktop app opens on the Game Launcher. It scans installed Steam libraries,
Epic Games Launcher manifests on Windows, and Epic and GOG installations managed
by Heroic on Windows and Linux. Use search, store filters, favorites and Rescan to
organize the library. Play hands the request to the corresponding installed
client. The client must have its launch protocol registered with the OS.

The browser preview uses sample games and cannot launch local titles. Live
launching requires the Tauri desktop app.

### Voice rooms, recording and memory

Open **Audio** to select devices and host or join a voice room. Invite friends
with the room code or QR image. The optional Steam friend picker uses a Steam
Web API key and a visible friends list. Opening Steam chat copies the invite
for you to paste. The key is not saved. See the
[Steam Web API documentation](https://partner.steamgames.com/doc/webapi/isteamuser).

The room host runs the relay inside GAMING-OCD on port 47831. The suggested
address is for the local network. Friends on other networks need an address
they can reach. Voice uses WebRTC and Google STUN. Some network combinations
require a TURN service, which is currently unavailable in the app. Rooms remain
connected while navigating between pages.

Open **Streaming** to share a screen with room participants or record locally.
Recording uses the desktop runtime's screen capture and media encoders, where
available. Captured dimensions are retained, and the selected bitrate controls
lossy compression. System audio availability depends on the runtime and capture
source. Recordings are saved under `Videos/GAMING-OCD`. Public streaming to
services such as Twitch is not yet integrated.

**Performance** includes an application memory cleanup action. It only trims
reclaimable memory belonging to the native GAMING-OCD process and does not
clear system caches or other applications' memory.

### Prerequisites

- Node.js (v20+) & `pnpm`
- Rust (MSRV 1.78+)
- Platform build dependencies (MSVC toolchain on Windows; WebKit2GTK on Linux)

### Development

```bash
# Install frontend dependencies
pnpm install

# Run frontend in browser preview mode
pnpm --filter desktop dev

# Browser preview without pnpm on PATH (requires installed node_modules)
npm run dev:web

# Launch desktop app with Tauri 2
pnpm --filter desktop tauri dev
```

## License

This project is licensed under the [MIT License](LICENSE).

