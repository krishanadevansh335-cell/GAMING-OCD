# Security and safety review

## P0 controls

- Desktop IPC errors must be visible; no fabricated PID, success, metrics or compatibility.
- Store credentials remain in their original launcher; GCC reads only local install metadata and calls official/documented launch interfaces.
- No security exclusions, anti-cheat interference, undocumented injection, service weakening, arbitrary downloaded executables or automatic system debloat.
- Process recovery uses PID plus creation identity; failed rollback retains journal and is surfaced. Until this is complete, invasive automatic Game Mode actions remain off.
- Validate user-selected executable paths and launch args; invoke processes without shell interpolation.
- CSP and Tauri capabilities use least privilege. Restrict room relay origin and review network/media permissions.
- Communication rooms require short-lived credentials, authenticated participants, rate limits, participant removal/report/block, and secure signaling/media configuration.
- Recording requires user-visible capture permission, explicit save destination, reliable finalization and resource limits.

## Current exposure

The project has a local WebRTC/room implementation, but the current code does not establish production-grade account auth, encrypted signaling, moderation or relay abuse resistance. The CSP now narrows sources but is not a substitute for Tauri capability review. Linux parity and native capture remain unverified.
