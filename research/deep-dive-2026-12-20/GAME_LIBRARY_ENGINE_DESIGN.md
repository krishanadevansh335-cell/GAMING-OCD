# Game library engine design

## Provider contract

```rust
trait LibraryProvider {
  fn id(&self) -> ProviderId;
  fn capabilities(&self) -> ProviderCapabilities;
  async fn scan_installed(&self, context: &ProviderContext)
    -> Result<Vec<DiscoveredGame>, ProviderError>;
  async fn launch(&self, game: &ProviderGameId, request: &LaunchRequest)
    -> Result<LaunchDisposition, ProviderError>;
}
```

Providers are independent and return errors with provider identity; one failed scan does not discard successful scans. The normalized record separates GCC UUID, provider namespace/external ID, store identity, actual launch provider, installation, launch actions, metadata provenance, and user-owned fields. A store ID is not the permanent GCC key.

## Persistence and matching

- SQLite is local source of truth for GCC identity and user metadata.
- `external_game_ids(provider_id, external_id)` is unique; scans upsert, never delete user records.
- Keep distinct installations; allow a user-confirmed link across provider aliases.
- Dedupe on known provider identity or explicit user link, never title/path equality alone.
- Keep artwork cache paths and source/licensing metadata; bound size and stale cleanup.
- Add manual game import with canonicalized path validation, executable picker, file existence status, and explicit args.

## Initial providers

1. Steam local installed manifests and registered steam URI.
2. Epic manifest + Heroic config scan, with store owner separate from launch handler.
3. Heroic supported URI/CLI handoff without storing credentials.
4. GOG/Amazon only through documented Heroic or official interfaces.
5. Emulator entries only as explicit user-added actions later.
