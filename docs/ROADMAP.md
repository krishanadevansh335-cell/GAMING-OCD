# ONYX development roadmap

The phases below define the requested priority order. Completion requires the relevant automated and live checks on supported systems. Existing code alone does not establish completion.

| Phase | Development milestone | Priority | Acceptance focus |
| --- | --- | --- | --- |
| 1 | Complete scanner and universal launch engine | Critical | Verify store adapters, stable identities, launch handoffs and failure reporting. |
| 2 | Finish desktop UI and glass design system | Critical | Check responsive layouts, keyboard navigation, loading states and visual consistency. |
| 3 | Complete hardware monitoring and FPS | Critical | Validate sensor availability and live frame capture on supported hardware. |
| 4 | OBS streaming integration | High | Verify connection, status and recording or streaming controls with OBS. |
| 5 | Stream Deck and phone controls | High | Verify pairing, authorized controls and reconnect on a local network. |
| 6 | Console mode and controller navigation | High | Test focus movement and actions with a physical controller. |
| 7 | Instant replay and clip editor | High | Verify buffer saving, clip playback and editing on supported capture sources. |
| 8 | Friends, messaging and secure voice | High | Verify authenticated invitations, messages, voice and reconnect across clients. |
| 9 | Game optimization and recovery | High | Verify reversible changes and recovery after interruption. |
| 10 | Display and peripheral management | Medium | Verify supported monitors and devices and report unsupported hardware. |
| 11 | ProtonDB and Bazzite integration | Medium | Validate sourced compatibility data and Linux behavior on Bazzite. |
| 12 | Remote play and mobile companion | Future | Define secure pairing, transport and platform support before implementation. |

## References

- [Feature backlog](FEATURE-BACKLOG.md)
- [ONYX module and source directory](modules/README.md)
- [Architecture](ARCHITECTURE.md)
- [Previous roadmap](ROADMAP-previous.md)
