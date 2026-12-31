# Local voice token service

Development-only service. It binds to `127.0.0.1`, has no user authentication, and must not be exposed to a network. It accepts room and display-name input and returns a ten-minute LiveKit token with access limited to that room.

## Start

From the repository root, use four PowerShell terminals:

```powershell
# Terminal 1: LiveKit (requires the livekit-server binary on PATH)
livekit-server --dev
```

```powershell
# Terminal 2: token service
Copy-Item services/voice-token/.env.example services/voice-token/.env
pnpm install
pnpm voice:token
```

```powershell
# Terminal 3: build the desktop executable without installer packaging
pnpm --filter desktop tauri build --no-bundle
```

```powershell
# Terminal 4: launch two independent desktop instances
Start-Process -FilePath .\target\release\gaming-ocd-desktop.exe
Start-Process -FilePath .\target\release\gaming-ocd-desktop.exe
```

Each instance gets a unique voice identity. Keep `services/voice-token/.env` private; the repo ignores it.

If Windows blocks capture, enable microphone access in **Settings → Privacy & security → Microphone**, including access for desktop apps, then restart the app.

Each join receives a unique participant identity, even when both instances use the same display name. The token service and LiveKit server are local development infrastructure only.

The voice-channel list polls the local token service's `/rooms` endpoint every five seconds. It shows participants reported by LiveKit, with a short identity suffix to distinguish prototype users that share the same display name.

## Manual voice checks

1. Open the `Duo lounge` in both app instances and select **Join voice channel**. Confirm both real participant cards appear.
2. Speak into each microphone in turn and confirm the other instance hears it.
3. Toggle **Mute microphone** in one instance; confirm the other side stops hearing it and sees the muted state. Unmute and confirm audio returns.
4. Toggle **Deafen**; confirm remote audio is silent and the local mic is muted. Join the room from the other app while deafened and confirm it remains silent. Undeafen and confirm remote audio returns while the previous mute preference is respected.
5. Leave, confirm the participant disappears from the other instance, then rejoin.
6. Stop and restart `livekit-server --dev` while connected. Confirm the UI reports reconnecting/disconnected; join again after the server is back.
