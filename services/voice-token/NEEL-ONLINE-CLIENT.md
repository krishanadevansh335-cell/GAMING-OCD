# NEEL online voice client

The desktop app defaults to the existing local voice flow. To build an online client, set `VITE_VOICE_MODE=online` in `apps/desktop/.env.local` and set `GCC_VOICE_SERVICE_URL` and `GCC_COMMUNICATION_URL` in the environment before compiling the Tauri app. Use the HTTPS base URLs of the online voice and communication services, without `/token` or `/v1`. These URLs are public configuration and contain no credentials. Loopback HTTP is allowed for development.

For a local integration test, start PostgreSQL and the communication server, configure the online token service as described in `ONLINE.md`, then use PowerShell from the NEEL repository root.

```powershell
$env:VITE_VOICE_MODE = 'online'
$env:GCC_COMMUNICATION_URL = 'http://127.0.0.1:47832'
$env:GCC_VOICE_SERVICE_URL = 'http://127.0.0.1:8798'
pnpm tauri:dev
```

The token service must use your LiveKit Cloud URL and server-side credentials. Keep API keys and secrets on the token server. Do not put them in `VITE_` variables. For friends on different networks, deploy both services and PostgreSQL with HTTPS and use their public base URLs at build time. No service has been deployed by this change.

Sign in through Online sync. In Audio Studio, open Manage squads to create a squad and add the other account by username. The other account must already be registered. Both accounts can then select the same room and join. Test microphone, mute, deafen, push-to-talk, window sharing with sound, stream volume, switching sections, and reconnecting. Use two separate devices or isolated OS profiles for separate accounts. The desktop credential store can be shared by instances on the same Windows profile.

The client polls access while connected and leaves if the room disappears or the session expires. Hosted voice also requires the server-side revocation worker described in `ONLINE.md` and the hosting plan.
