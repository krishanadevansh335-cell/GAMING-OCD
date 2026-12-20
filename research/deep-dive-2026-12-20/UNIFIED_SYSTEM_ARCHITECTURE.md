# Unified system architecture

```text
Tauri shell (React desktop / optional controller UI)
└── GCC application core (managed state, typed IPC, event bus)
    ├── Library engine
    │   ├── Provider adapters (Steam, Epic, Heroic, manual)
    │   ├── metadata/artwork cache with source/license provenance
    │   └── launch dispatcher -> process monitor/session events
    ├── Compatibility engine (facts + source + checked timestamp)
    ├── Telemetry engine (read-only typed samples)
    ├── Safe profile/recovery engine (preview, journal, verify, rollback)
    ├── Local SQLite (GCC IDs, provider IDs, preferences, sessions)
    ├── Windows adapter / Bazzite adapter (capability-discovered)
    ├── Media/recording adapter (portal/native/OBS capabilities)
    ├── Optional communication room client (service boundary)
    ├── Giveaway metadata providers -> notifications -> official links
    └── Controller navigation layer
```

The desktop process owns orchestration and local storage. Store clients own authentication, ownership/DRM and game installation. Telemetry remains local. A social chat backend, if selected, runs independently; it is never a hidden embedded microservice. Keep provider errors isolated and capability-gate features per OS.
