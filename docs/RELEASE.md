# Windows release readiness

## Current packaging workflow

`.github/workflows/release-windows.yml` builds an NSIS updater on a `v*` tag and uploads it with `latest.json` to a **draft** release in `GAMING-OCD-Releases`. The workflow verifies the key pair before building, then verifies the uploaded installer, signature, version and manifest. It refuses to modify an existing published release. Review and publish the draft manually after validation.

Before building, `scripts/Test-WindowsRelease.ps1` checks that Rust, pnpm and Tauri versions agree, verifies the PresentMon SHA-256 and Intel Authenticode signature, and checks that all bundled notices exist. For a local build containing both MSI and NSIS bundles, its `-VerifyBundles` option checks the outputs and writes `SHA256SUMS.txt`.

## Signing and updates

The installers currently have no GCC publisher signature. A trusted Windows code-signing certificate and protected signing key are required before claiming verified publisher identity or distributing signed installers.

The updater uses Tauri signatures with signed version enforcement. Normal development builds have no trust key and disable update checks. Release builds receive the public key through a generated configuration file. Windows Authenticode publisher signing remains a separate task.

### Configure the protected release environment

1. Generate a permanent Tauri updater key pair on a trusted machine using `pnpm --filter desktop exec tauri signer generate --write-keys <secure-path-outside-the-repository>`. Protect the private key with a password and keep an offline recovery copy. Losing it prevents updates to existing installations.
2. In the source repository's `release` environment, set the variable `ONYX_UPDATER_PUBLIC_KEY` to the contents of the generated `.pub` file. Set secrets `TAURI_SIGNING_PRIVATE_KEY` to the private key contents, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to its password, and `GCC_RELEASES_TOKEN` to a token with release write access to `krishanadevansh335-cell/GAMING-OCD-Releases`. Never commit or share the private key.
3. Ensure the releases repository is public and its latest published release contains `latest.json` and the installer. Increment the workspace, desktop and Tauri versions together, then push a matching `v<version>` tag to run the workflow.
4. Review the verified draft, publish it, and test an upgrade from an older installed build on Windows. The first installed build must contain the same public key used for subsequent releases.

The app checks at startup and periodically when enabled. Installation requires user approval. A failed download or signature verification can be retried. For a faulty published release, withdraw it from the latest feed and publish a corrected higher version. Keep previous installers and data backups available for manual recovery. Automatic OS-level rollback is not provided.

Run `./scripts/Test-UpdaterSigning.ps1` to verify signing, tamper rejection and version rejection with disposable local keys. The live release feed and Windows upgrade still require an end-to-end release test.

## Release checks

- Run the Windows release workflow and download the NSIS installer and updater manifest from the draft.
- Install on a clean Windows 10/11 account and verify launch, upgrade, uninstall and user data preservation.
- Verify OBS, local credentials, library database and recording paths after installation and upgrade.
- Review installer signatures and checksums before publishing.
- Keep Linux/Bazzite packaging and runtime checks in its later platform milestone.
