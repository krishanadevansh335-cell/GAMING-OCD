# Development

## Prerequisites

Install Node.js 20+, pnpm 12.23.0, Rust 1.90 or later (required by the current Tauri updater plugin), the Visual Studio C++ build tools, and WebView2 on Windows.

## Commands

```powershell
pnpm install
pnpm --filter desktop dev
```

If `pnpm` is not on `PATH` but dependencies are already installed, start the browser preview with:

```powershell
npm run dev:web
```

Continue with the desktop app and checks using the pinned pnpm version:

```powershell
pnpm --filter desktop tauri dev
pnpm --filter desktop typecheck
pnpm --filter desktop build
cargo fmt --all -- --check
cargo check --workspace
cargo test --workspace
```

The browser preview does not require native Tauri APIs for the current shell. No mock game data or simulated device state is supplied.

## Architecture

The React shell owns navigation and visual state. The Tauri bridge exposes typed commands for library discovery and launch, SQLite-backed favourites and sessions, CPU/RAM metrics, Game Mode configuration, audio, recording, OBS, and local application updates. Browser preview can render the UI, but native discovery, device access, launch, and update installation require the desktop app. Rust responsibilities are split by modules and crates, and SQLite migrations preserve user data.

## Scope rule

Pages not specified for implementation remain labelled placeholders. Do not add operational controls, sample game entries, fabricated telemetry, compatibility claims, or simulated success states.
