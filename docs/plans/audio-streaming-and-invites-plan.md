# GCC Audio, Streaming, Recording, and Invites Plan

## Status

Proposed implementation plan. This document records the intended product behavior and build order; it does not claim that these features are complete.

## Goal

Make GAMING-OCD the place where a player can set up their sound, join friends, talk, share a screen, and record gameplay. The core experience stays inside GCC. OBS remains an optional, fully connected capture engine for users who want its scenes, encoders, and mixer.

Use Discord as a feature reference for voice controls and screen sharing. Keep GCC’s own layout and visual identity. Do not copy Discord assets or interface code.

Keep local audio, recording, and LAN play usable without a GCC account. A signed-in account adds friends, presence, and direct invites. A guest invite lets a friend join one room without creating an account.

## Current State and Gaps

The repository currently has:

- Audio input/output selection, a microphone level test, and a speaker test tone.
- A WebRTC voice-room prototype with mute, deafen, browser audio processing constraints, and room codes/QR codes.
- A built-in screen recorder using `MediaRecorder`, plus screen sharing inside a room.
- Basic OBS detection and launch commands, but no complete OBS control surface.

The current voice relay is explicitly legacy and experimental. It binds to loopback, so another device cannot reach it. The room invite flow is not an authenticated friend-invite system. The built-in recorder uses lossy codecs and cannot promise mathematically lossless quality. These limits must remain visible until replaced.

## Product Design

### One Audio and Capture Studio

Keep Audio Studio and Streaming as discoverable navigation items, while sharing one session state and one consistent control model. Audio Studio is the home for voice and devices. Streaming opens the same studio at capture controls. When a user is already in a room, moving between sections must not disconnect them.

The studio should show:

1. **Voice status:** disconnected/connecting/connected, room name, participant count, and a clear leave control.
2. **Always-visible call controls:** mute, deafen, push-to-talk status, screen share, and recording status.
3. **Audio devices and processing:** input/output selection, mic test and level, voice activation, push-to-talk, sensitivity, per-user volume, and processing controls.
4. **Capture controls:** choose GCC Recorder or OBS, choose what to capture, select audio tracks, quality, and start/stop/pause state.
5. **Invite controls:** share a code/QR, send to a signed-in GCC friend, or open a platform client to send the code manually.

Use the existing GCC dark theme, green accent, card spacing, and Neel-branch placement conventions. Use plain status labels and real backend state. Never display a room, recording, stream, or OBS connection as active unless the corresponding engine confirms it.

## Audio and Voice Requirements

### Audio device controls

- Select microphone and output device independently, with system-default fallback when a device disappears.
- Persist device preferences locally. Keep device names and controls available in offline mode.
- Include microphone test/level meter, speaker test, input gain, output level, and a visible selected-device label.
- Provide a recoverable “reset audio settings” action.

### Discord-like voice controls

- **Input mode:** Voice Activity and Push-to-Talk. PTT must support configurable global hotkeys and show when it is transmitting.
- **Voice activity:** automatic and manual input threshold with a live level meter.
- **Processing:** separately configurable echo cancellation, noise suppression, noise reduction, and automatic gain control. Detect supported processing per platform and explain when a control is unavailable. Do not advertise Discord’s proprietary Krisp processing as included.
- **Call controls:** mute, deafen, disconnect, participant speaking indicators, and per-participant receive volume.
- **Attenuation:** optional configurable reduction of game/system output while another participant speaks. Keep it off by default and use a reversible per-session audio route.
- **Audio reliability:** reconnect indicators, device-loss recovery, playback-unlock guidance, and clear errors for permission or audio-engine failures.

Do not promise identical audio processing on every platform. Browser/WebRTC constraints vary. Prefer native or audited open-source processing where required; verify licenses before adding a DSP dependency.

### Voice transport

- Retire the unauthenticated loopback relay from the user-facing room flow after the replacement is ready.
- Use the authenticated communication server for signed-in presence, room membership, and signaling.
- For guests, issue a short-lived, room-scoped guest capability. It must not grant access to profiles, messages, other rooms, or friend data.
- Keep the media transport encrypted. Use a production SFU/relay for internet rooms and a documented LAN path for local rooms. Do not assume STUN alone will work through restrictive NAT; provide TURN/SFU fallback and report connectivity state.
- Start with small friend groups and a documented participant limit. Scale only after bandwidth, CPU, and reconnect behavior are measured.

## Invites and Friends

### Offline or not signed in

- Allow a local profile to create an invite without an online account.
- Offer **LAN invite** when peers can reach the host on the local network. Label it “LAN only” and show the network requirement.
- Offer **guest online invite** through the GCC communication service. Joining requires no GCC account, but the guest token is short-lived and only authorizes one room.
- Generate a copyable code and QR for either invite type. QR payloads must not expose a raw host address or permanent room identifier.
- Show expiry, remaining uses, and a revoke button. Default to a short expiry and single use; let the host create another invite when needed.

### Signed-in users

- Add a GCC friends list with online/away/offline presence and direct “Invite to room” actions.
- Send invites over the authenticated communication service and show accept/decline state to both users.
- Allow a signed-in user to join by invite code/QR as an alternative.
- Keep friend lookup and room membership server-authorized; never trust client-provided friend IDs or room roles.

### Steam and Epic

- Do not ask for Steam/Epic passwords and do not scrape client files for friend lists.
- Steam: initially open Steam Friends/chat and copy a GCC invite code. Add automatic friend selection only through an official supported user-authorized interface.
- Epic: initially open Epic Games Launcher and copy the invite code. Integrate Epic Online Services friends only after its official authentication, consent, and distribution requirements are reviewed.
- If the friend is not signed into GCC, the copied guest code/QR remains usable.

## Screen Sharing

- Start sharing from the room control bar and offer application-window or display selection where the OS supports it.
- Show a preview and an explicit “Start sharing” action after selection.
- Include separate controls for system audio and microphone audio, with a confirmation when system audio capture is unavailable.
- Offer sensible resolution and frame-rate choices, including an automatic mode, and show the selected capture settings.
- Provide pause, resume, stop, and sharing indicators for the owner and viewers.
- Show participant-specific permissions and viewer connection quality. Do not require the host to leave the room to open a separate streaming product.
- Use platform-native capture APIs when WebView capture is insufficient. Verify game capture, display capture, and system audio independently on Windows. Treat Bazzite/Linux capture as a separate runtime gate.

## Recording

### Built-in GCC Recorder

- Keep a first-party recorder in GCC; it must work without OBS or an online account.
- Capture a selected game/window/display, preserving the selected capture resolution and frame rate unless the user deliberately chooses a lower output setting.
- Make system/game audio and microphone separate selectable tracks where supported. Allow a simple mixed track for quick clips.
- Provide quality modes with honest trade-offs:
  - **Compact:** hardware encoder when available, quality-targeted compression, smaller files.
  - **High quality:** hardware encoder and a high-quality constant-quality preset.
  - **Visually lossless:** larger files and higher GPU/storage use; label it as encoder-dependent.
  - **Lossless:** optional only when supported, with an explicit storage warning.
- Use a crash-resilient recording container such as MKV where supported, then offer remux to MP4. Never describe lossy output as lossless or guarantee no visible change at arbitrary bitrate.
- Show recording timer, file size, disk space warning, output path, pause/resume, and save/failed status. On failure, preserve any recoverable file and give a useful error.
- Default output folder: `Videos/GAMING-OCD`; allow the user to change it.

### OBS integration

- Restore OBS as a real connected option beside GCC Recorder. Do not treat “launch OBS with `--startrecording`” as complete integration.
- Discover OBS and connect through the built-in obs-websocket v5 interface when enabled.
- Show connection state and let the user configure host/port and authentication. Default to loopback only. Store the websocket password in OS credential storage; never put it in frontend storage, logs, or invite data.
- Support scene/profile selection, preview of active scene, start/stop/pause recording, start/stop streaming, replay-buffer save, recording path/status, and actionable connection errors.
- Keep OBS’s output, audio routing, encoder, and scene settings authoritative when OBS is selected. GCC should issue explicit controls and reflect OBS responses.
- OBS not installed or websocket disabled must not block GCC Recorder.

## Implementation Architecture

- **Frontend:** React/TypeScript studio pages and shared Zustand stores for voice, capture, invites, and OBS. Keep UI state derived from engine events and responses.
- **Tauri IPC:** typed commands for device enumeration, audio preference persistence, capture lifecycle, OBS connection/control, and invite actions. Return typed outcomes/errors.
- **Voice/media engine:** isolate capture, WebRTC/SFU transport, audio mixing/processing, and screen sharing behind Rust/frontend service interfaces. Keep the existing `RoomClient` only as a migration reference until replacement behavior is verified.
- **Communication server:** own authenticated friends, room membership, online invites, guest-token issuance, revocation, and signaling authorization. Keep the SQLite game library separate.
- **OBS adapter:** implement an authenticated local obs-websocket client with a small supported request surface and status events.
- **Persistence:** local preferences stay local; online friends and invite records are server-owned. Do not mirror room secrets into SQLite or browser local storage.

## Delivery Plan

### Phase 0 — Product shell and truthful status

- Bring Audio Studio and Streaming into the shared studio layout.
- Make the legacy/local-only room warning and current capture limitations accurate.
- Add typed status presentation for room, recorder, OBS, and device failures.

**Exit:** all UI states are driven by actual engine state; no mock online friends or fake connected status.

### Phase 1 — Audio controls

- Device selection, mic test/levels, input mode, PTT hotkey, threshold, processing toggles, attenuation, and per-user volume.
- Persist preferences and recover from device changes.

**Exit:** two-client voice test confirms PTT/VAD, mute/deafen, processing selection, volume adjustment, device change, and reconnect on Windows.

### Phase 2 — Invites and room access

- Replace loopback-only room creation with authenticated online rooms and scoped guest access.
- Add LAN-only room mode, expiring/revocable codes, QR scan/share, and signed-in GCC friend invites.
- Keep Steam/Epic client shortcuts as copy/share workflows until official friend APIs are approved and implemented.

**Exit:** signed-in user, offline local-profile host, and non-account guest each complete their intended invite path; expired, revoked, reused, and unauthorized codes fail safely.

### Phase 3 — Screen sharing

- Add window/display picker, preview, system-audio toggle, quality controls, pause/resume/stop, and viewer status.
- Connect screen sharing to the same room controls and transport as voice.

**Exit:** two clients can share and view screen plus supported audio; permission denial, network loss, and stopping capture produce clear state changes.

### Phase 4 — GCC Recorder quality and recovery

- Add quality-targeted encoder options, separate audio tracks, format safety, pause/resume, disk checks, and recoverable failures.
- Preserve requested capture dimensions and report actual encoded dimensions.

**Exit:** gameplay recordings on supported Windows capture paths play correctly, have the selected audio tracks, and retain expected resolution/frame rate; crash-safe container behavior is checked.

### Phase 5 — OBS connection

- Add authenticated obs-websocket detection, connection setup, scene/status, stream/record controls, pause, and replay buffer.

**Exit:** with OBS running, GCC reflects actual OBS state and controls stream/record start-stop; wrong password, unavailable port, OBS shutdown, and unsupported OBS version show actionable errors. GCC Recorder remains usable when OBS is absent.

### Phase 6 — Stability and platform gates

- Test two separate desktop clients, LAN and internet connectivity, guest invites, screen-share audio, recording, OBS, reconnect, and permission failures.
- Add Windows CI for types/build and Rust command contract tests. Run manual media tests on real Windows hardware.
- Validate each Linux/Bazzite capture and audio path separately before advertising support.

## Acceptance Checklist

- [ ] User can set mic/output, hear a test tone, see mic level, and recover from device changes.
- [ ] User can choose Voice Activity or PTT and configure threshold/hotkey.
- [ ] Noise/echo/gain controls represent real supported processing and report unsupported states accurately.
- [ ] Per-person volume, mute, deafen, attenuation, and connection health work in a two-client room.
- [ ] Local profile can invite on LAN without an online account.
- [ ] Guest can join a scoped online room from an expiring/revocable code or QR without creating an account.
- [ ] Signed-in GCC friends can receive and accept direct invites.
- [ ] Steam/Epic buttons never claim an invite was sent unless the client confirms it; code copy is always available.
- [ ] Screen-share owner can select, preview, start, pause, resume, and stop capture; viewers can see connection state.
- [ ] Built-in recorder saves locally without OBS, shows actual resolution/frame rate/audio tracks, and uses honest compression labels.
- [ ] OBS can connect securely and provide real scene, recording, and stream state and controls.
- [ ] No public unauthenticated relay, hard-coded credentials, raw long-lived invite tokens, or fabricated active state.
- [ ] Gaming and local audio/recording remain usable when GCC accounts or the communication server are offline.

## External Reference Sources

These documents inform feature expectations; they do not define GCC’s visual design or require copying Discord behavior exactly.

- [Discord Voice and Video troubleshooting and settings](https://support.discord.com/hc/en-us/articles/360045138471-Discord-Voice-and-Video-Troubleshooting-Guide)
- [Discord voice input modes](https://support.discord.com/hc/en-us/articles/211376518-Voice-Input-Modes-101-Push-to-Talk-Voice-Activated)
- [Discord Krisp noise suppression](https://support.discord.com/hc/en-us/articles/360040843952-Krisp-FAQ)
- [Discord Go Live and screen share](https://support.discord.com/hc/en-us/articles/360040816151-Go-Live-and-Screen-Share)
- [Discord invite links](https://support.discord.com/hc/en-us/articles/208866998-Invites-101)
- [OBS remote control and websocket security](https://obsproject.com/kb/remote-control-guide)
- [OBS standard recording output](https://obsproject.com/kb/standard-recording-output-guide)
- [OBS recording quality presets](https://obsproject.com/kb/recording-encoder-presets-guide)
- [OBS WebSocket v5 protocol](https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md)
