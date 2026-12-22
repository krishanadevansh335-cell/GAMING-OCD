# Antigravity implementation prompt

Work in the existing GAMING-OCD repository. Implement only items 4–6 below. Preserve the user's working tree and concurrent work on the HUD, artwork and performance reports. Leave game discovery and launching unchanged. Do not push or deploy.

## 4. Game Mode presets

Build built-in Balanced and Gaming presets using supported OS power settings where available. Show the active plan, changes proposed and whether a setting is supported. Let users create and reset custom presets. Save the previous settings before applying changes and restore them on exit, cancellation and recovery after a crash. Report failures accurately. Keep automatic process suspension disabled. Keep Windows and Linux implementations separate and avoid claiming Bazzite support without a live test.

## 5. OBS integration

Extend the existing Streaming page and Rust backend using the documented obs-websocket v5 protocol. Support connection status, scene selection, recording and streaming start/stop with explicit user actions, and useful errors. Handle reconnects and authentication. Keep the endpoint local by default and store any password in OS credential storage. Never log secrets. Preserve the built-in recorder. Test against a local OBS instance when available and use a mock server for automated protocol tests.

## 6. Communication reliability

Verify the existing authenticated REST and WebSocket flows with PostgreSQL and two independent local clients. Cover login, session restoration and revocation, private messages, invitations, permissions, blocking, reconnects and unauthorized requests where implemented. Fix confirmed defects within this scope. Keep legacy voice rooms isolated and offline gaming usable without an account. Mark unavailable runtime checks as blocked with their exact prerequisites.

Run applicable Rust, frontend and native checks. Report changed files, commands, results and remaining limitations. Coordinate edits to shared files carefully. Do not add unrelated features or commit or push without authorization.
