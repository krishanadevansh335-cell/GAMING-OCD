# ADR-0001: Windows-first MVP with modular launcher integrations

## Status

Accepted

## Date

2026-12-20

## Context

GCC already has a Tauri/React desktop app and Rust crates for game discovery, launch, performance, Game Mode, and OS routing. The current codebase also has Bazzite-specific work. The project prompt sets Windows 11 as the first release and asks for progressively added storefront integrations. Store clients expose different launch and library capabilities, and the project must preserve their authentication, DRM, ownership checks, and anti-cheat behavior.

## Decision

- Windows 11 is the first release target. Linux/Bazzite remains a later adapter milestone, and existing Bazzite code is preserved.
- Each store integration is an independent adapter with explicit capabilities and isolated errors.
- GCC uses official or documented launch mechanisms and leaves authentication and security checks to the original launcher.
- Normalized game data distinguishes storefront identity from the launcher used to install or launch a game.
- SQLite persists user-managed game data. Store scanners remain responsible for installed-game discovery.
- The core domain, launch strategy selection, and persistence interfaces remain platform-neutral. OS calls live in `platform/windows` and `platform/linux`.

## Alternatives considered

### Keep the current dual-boot scope as the MVP

This preserves the original GAMING-OCD direction. The latest project prompt instead defines Windows 11 as the first target, so Linux release acceptance is deferred while existing code remains intact.

### Build one general launcher adapter for every store

This would simplify the interface initially but would hide differences in authentication, installed-game metadata, and launch protocols. Independent adapters allow failures and unsupported capabilities to be reported accurately.

### Launch game executables directly whenever possible

Direct launching can bypass launcher-managed configuration, runners, ownership checks, or expected handoff behavior. Use a documented launcher protocol or supported CLI when available. Direct launch remains available for user-added local titles and platforms that explicitly support it.

## Consequences

- The MVP roadmap prioritizes Windows library persistence, local game management, launch safety, and storefront adapters.
- Linux work is not a prerequisite for Windows MVP completion, but the module boundaries remain compatible with a later Linux implementation.
- Storefronts without stable supported interfaces may have limited capabilities or remain deferred.
- Existing Bazzite, voice-room, recording, and memory-cleanup code is preserved. It is outside the new MVP path where the latest prompt excludes its expansion.
- Compatibility claims and performance improvements need evidence. GCC must show unavailable or unverified states where evidence is missing.
