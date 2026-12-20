# Mumble Networking & Protocol

- **Source Evidence:** `src/mumble/ServerHandler.cpp`, `src/crypto/`, `src/Mumble.proto` (`0d30a6da86c4b2ffd42db13bba62abbed0618ff6`)

- **Control Channel:** TLS 1.2+ over TCP using **Protobuf** (`Mumble.proto`) messages for auth, channels, user states, and text.
- **Voice Channel:** Low-latency **UDP** encrypted with **OCB2-AES128** carrying Opus voice frames (with TCP tunnel fallback when UDP is blocked).
- **Decision:** Rebuilding this protocol/server stack in `GAMING-OCD` is unjustified; use official Mumble client binaries.
