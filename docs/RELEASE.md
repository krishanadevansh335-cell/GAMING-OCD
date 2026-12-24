# Windows release readiness

## Current packaging workflow

`.github/workflows/release-windows.yml` builds the Windows application, MSI and NSIS installers on a `v*` tag or manual workflow run. It uploads installers and SHA-256 checksums as workflow artifacts. It does not publish a GitHub Release or install updates automatically.

Before building, `scripts/Test-WindowsRelease.ps1` checks that Rust, pnpm and Tauri versions agree, verifies the PresentMon SHA-256 and Intel Authenticode signature, and checks that all bundled notices exist. After packaging, it checks the MSI and NSIS outputs and writes `SHA256SUMS.txt`.

## Signing and updates

The installers currently have no GCC publisher signature. A trusted Windows code-signing certificate and protected signing key are required before claiming verified publisher identity or distributing signed installers.

Automatic desktop updates are not configured. Enabling Tauri updates requires a permanent updater signing key, its matching public key, a public endpoint for signed update manifests, and a tested update prompt and recovery flow. Keep the private key outside source control. Do not publish updates until signature verification has been tested.

## Release checks

- Run the Windows release workflow and download the MSI, NSIS installer and checksum file.
- Install on a clean Windows 10/11 account and verify launch, upgrade, uninstall and user data preservation.
- Verify OBS, local credentials, library database and recording paths after installation and upgrade.
- Review installer signatures and checksums before publishing.
- Keep Linux/Bazzite packaging and runtime checks in its later platform milestone.
