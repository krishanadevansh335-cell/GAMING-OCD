# Feature Analysis: WinGet CLI (`microsoft/winget-cli`)

- **Canonical URL:** `https://github.com/microsoft/winget-cli`
- **Branch / Commit SHA:** `master` @ `385269ac8938ef7dd62eec2f3ceb99fbc2f8f5c3`
- **License:** `MIT` (`LICENSE`)
- **Windows Classification:** `WINDOWS_NATIVE`
- **Integration Method:** `B. OFFICIAL_INTEGRATION` (Optional companion via `winget` CLI subprocess)

---

## 1. Repository Purpose & Architecture
Official Windows Package Manager client (`src/AppInstallerCLI/`, `src/AppInstallerCLICore/`, `src/Microsoft.Management.Deployment/`).

## 2. Integration Mechanism for GAMING-OCD
- **Optional Companion App Manager (Later Release):** Instead of bundling installers or maintaining download URLs, `GAMING-OCD` can invoke `winget` CLI (`winget list`, `winget install --id ...`, `winget upgrade`) to help users install optional companions (Discord, OBS Studio, PresentMon, Heroic, OpenRGB) or check driver/runtime prerequisites.
- **Permissions:** `winget` itself handles UAC elevation prompts per package installer when needed; `GAMING-OCD` stays unprivileged.
- **License:** `MIT` — zero licensing friction when invoking the pre-installed Windows `winget.exe` CLI.
