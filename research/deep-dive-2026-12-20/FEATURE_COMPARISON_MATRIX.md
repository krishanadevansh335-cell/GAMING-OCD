# Feature comparison matrix

| Feature | Playnite | Heroic | GameHub | Heronite | Irori | GCC decision |
|---|---|---|---|---|---|---|
| Store/provider abstraction | SDK plugins | Runner adapters | Store collectors | Extensions/providers | Rust crates/providers | Stable Rust provider interface, capabilities and isolated errors |
| Stores | Many via plugins | Epic/GOG/Amazon + others | Steam/GOG/Humble etc. | Multiple and extensible | Broad, including Steam/Epic/GOG/Amazon/itch | Start Steam/Epic/Heroic; add only with supported local interface |
| Manual games | Supported | Sideloaded | User collection | Supported | Supported | P1, explicit executable selection and validation |
| Dedupe / identity | Core model/provider IDs | Store IDs | Store-specific | Unified collection | Unified collection/import | GCC UUID plus provider namespace/external ID; merge only by explicit identity |
| Metadata/art | Plugin sources and cache | Store metadata | Store integrations | Source extensions/cache | Optional online providers | Cache with provenance, license and safe fallback |
| Playtime/session | Play controllers | Runner/process state | Launch/process support | Session statistics | Session and achievement support | Track only verified launch/stop; protocol handoff is not an active PID |
| Proton/Wine | Windows-oriented | Strong | Wine wrapper | Proton/Wine management | Wine/Proton/umu | Capability-gated Linux integration; do not select hidden system runtimes |
| Controller UX | Fullscreen | Controller use varies | GTK | Console mode | Console mode | Add controller navigation as later milestone |
| Giveaways | No | Store library features | No | No | Deal tracking | Public feed only; no auto-login/claim |
| Tuning | No invasive engine | Runtime launch settings | Wine integration | Profiles/tools | Optional helpers | No broad service/process suspension/security weakening |
| Communication | None | None | None | Discord RPC | Discord RPC | Independent small room prototype only after threat review; no service clone |
| License posture | MIT | GPL-3.0-only | GPL-3.0 | GPL-3.0-only | GPL-3.0-or-later | Reimplement concepts; external process protocol where appropriate |
