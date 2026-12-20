# Windows updates

The source repository stays private. Signed installer artifacts and `latest.json` are published to the public `GAMING-OCD-Releases` repository so installed copies can check and download updates without embedding a GitHub credential.

## One-time setup

1. Create a public repository named `GAMING-OCD-Releases` under `krishanadevansh335-cell`, with a `main` branch.
2. Create a fine-grained GitHub token scoped only to that repository with Contents read/write, then add it to the private source repository as the Actions secret `GCC_RELEASES_TOKEN`.
3. Generate a Tauri updater signing key pair. Keep the private key outside the repository and store it in the source repository's Actions secrets as `TAURI_SIGNING_PRIVATE_KEY`. Store its password as `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` when set. Put only the public key in `apps/desktop/src-tauri/tauri.conf.json` at `plugins.updater.pubkey`.
4. Configure the source repo's `release` Actions environment to permit the workflow.

## Publishing a release

Update the project version consistently, then push a version tag such as `v0.1.1` to the private source repository. GitHub Actions builds a signed Windows NSIS installer and creates a draft release in the public artifact repository. Review and publish that draft to make it visible to installed copies.

GCC checks at startup when automatic checks are enabled. It asks before installing an update. Tauri verifies the signature against the embedded public key.

Never commit or paste the updater private key or GitHub token into the source tree or chat. Public releases expose compiled installers and updater metadata, not the private source code.
