# Repository Analysis: Playnite (`JosefNemec/Playnite`)

- **Canonical URL:** `https://github.com/JosefNemec/Playnite`
- **Default Branch / Inspected Commit SHA:** `master` @ `4673c9e0cb8ab58c308e1d2c4a31efc222d35730`
- **License:** `MIT` ([LICENSE.md](https://github.com/JosefNemec/Playnite/blob/4673c9e0cb8ab58c308e1d2c4a31efc222d35730/LICENSE.md))
- **Classification:** `E. ARCHITECTURE_REFERENCE` (MIT-compatible reference for unified library schema, plugin contracts, and fullscreen UX)

---

## 1. What the Project Does
Playnite is a mature, open-source Windows video game library manager and fullscreen launcher supporting Steam, Epic, GOG, EA, Battle.net, emulators, metadata scraping, and third-party plugins.

## 2. Actual Architecture
Modular .NET (C# / WPF) solution (`source/`):
- **`Playnite/`**: Core engine, game database, metadata/import pipeline, process/session tracker.
- **`PlayniteSDK/`**: Public extension contract (`Plugins`, `Models`, `Database`, `Events`, `Extensions`, `Data`) cleanly decoupling core from storefront/metadata plugins.
- **`Playnite.DesktopApp/`** & **`Playnite.FullscreenApp/`**: Dual UI shells (desktop management vs 10-foot controller-first fullscreen UI) sharing one core.
- **`Playnite.BrowserProcess/`**: Isolated web view helper for storefront OAuth logins.

## 3. How Main Features Work Internally
- **Plugin/Adapter Contract (`PlayniteSDK/Plugins/`):** Storefronts implement `LibraryPlugin` (`GetGames()`, `GetInstallActions()`, `GetPlayActions()`). Game launching returns a `PlayController` that monitors process trees and fires `OnStopped` when the game exits — even when launched via URI (`steam://`)!
- **Unified Game Model (`PlayniteSDK/Models/`):** Normalizes `GameId`, `PluginId`, `InstallDirectory`, `IsInstalled`, `Playtime`, `LastActivity`, `GameActions`, `Platforms`, `Genres`, `CoverImage`/`BackgroundImage`.
- **Fullscreen Controller UX (`Playnite.FullscreenApp/`):** Separates keyboard/mouse desktop views from gamepad-navigable fullscreen views.

## 4. Important Source Directories & Files
- `source/PlayniteSDK/Plugins/` — `LibraryPlugin`, `MetadataPlugin`, `PlayController` interfaces.
- `source/PlayniteSDK/Models/` — Canonical game metadata schema.
- `source/Playnite/` — Core database, game monitor, and import/merge logic.
- `source/Playnite.FullscreenApp/` — Controller-first UI architecture.
- `source/Tests/` — Unit test suite.

## 5. Main Dependencies
- .NET Framework / WPF, LiteDB (embedded local NoSQL DB), CefSharp / WebView for storefront auth, Newtonsoft.Json.

## 6. Communication Mechanisms
- In-process .NET plugin loading (`Assembly.LoadFrom`), IPC with `Playnite.BrowserProcess` for isolated storefront login cookies.

## 7. Security & Permission Requirements
- Runs under **standard user privileges** (no always-admin requirement). Isolates storefront OAuth webviews in `Playnite.BrowserProcess`.

## 8. License Implications
- **MIT License**: Permissive and directly compatible with `GAMING-OCD` (MIT). Design patterns, schemas, and extension contracts can be adapted freely with attribution if any snippets are referenced. (Note: bundled third-party dependencies in `references/` retain their own licenses.)

## 9. Useful GCC Features
- **`PlayController` / `InstallController` abstraction:** Cleanly models URI-launched games (Steam/Epic/EA) where the launcher returns immediately and the game process spawns asynchronously.
- **Unified `GameEntry` metadata schema:** Duplicate detection, custom categories, playtime tracking, and broken-install detection (`InstallDirectory` validation).
- **Dual-mode UI discipline:** Gamepad-navigable fullscreen shell backed by the same `useGameStore` / Tauri IPC layer.

## 10. Recommended Integration Assessment (`E. ARCHITECTURE_REFERENCE`)
- **Benefit:** Very high — gold-standard reference for Windows game library data modeling and `PlayController` session tracking.
- **Complexity:** Low as reference; medium to implement equivalent traits in Rust (`gcc-library`, `gcc-launcher`, `gcc-database`).
- **Dependencies:** Zero (.NET/WPF is not added to our Tauri/Rust stack).
- **License / Security Implications:** MIT-compatible; reinforces unprivileged execution.
- **Maintenance Burden / Performance Overhead:** None.
- **Windows / Linux Compatibility:** Playnite itself is Windows-only, but its trait/model design maps cleanly to both `platform/windows` and `platform/linux` in Rust.
- **Testing Requirements:** Unit-test `GameEntry` normalization, duplicate detection, and `PlayController` lifecycle states.

## 11. What Should Not Be Copied
- .NET/WPF/CefSharp runtime stack or LiteDB (GCC uses Rust + SQLite + Tauri 2).

## 12. Known Limitations
- Windows-only codebase; relies on C#/.NET plugins rather than cross-platform Rust/Web UI.

## 13. Evidence & Source References
- `https://github.com/JosefNemec/Playnite` @ `4673c9e0cb8ab58c308e1d2c4a31efc222d35730` (`master`)
- Inspected files: `LICENSE.md`, `source/PlayniteSDK/Plugins/`, `source/PlayniteSDK/Models/`, `source/Playnite.FullscreenApp/`
