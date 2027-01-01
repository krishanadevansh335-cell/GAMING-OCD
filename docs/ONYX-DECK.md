# ONYX Deck

Open ONYX Deck from the sidebar. Edit any key to choose an action, label, icon and color. Layouts are saved on the device. A layout can be associated with an installed game and selected automatically when its session starts.

OBS actions use the connection and saved password from Broadcast. Voice actions require an active voice room. Music controls use the current Audio Studio queue. Application shortcuts launch the selected absolute executable path without a shell. Controller buttons are opt-in and work while Deck is open.

## Phone pairing

Phone control is off by default. Configure a trusted HTTPS reverse proxy that forwards the root of a dedicated origin to `http://127.0.0.1:47839`. Use a certificate trusted by the phone and restrict access to your intended network. The proxy must preserve the browser's Origin and Cookie headers and forward Set-Cookie responses. Do not expose the loopback listener directly or downgrade HTTPS.

Enter that HTTPS origin in Phone control and generate the QR code. Scan it within five minutes. The code can be used once and the resulting secure, HTTP-only session expires after one hour. Keep the Deck page open. Stop pairing or leave the page to shut down the bridge and invalidate the session. Stream changes and stopping a recording still require confirmation on the PC.

The bridge is available only while explicitly enabled. A real phone and a trusted HTTPS proxy are needed for end-to-end verification.
