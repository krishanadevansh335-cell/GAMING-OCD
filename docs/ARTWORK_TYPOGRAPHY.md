# Game typography

GCC applies display fonts to game titles on Home, in the library and in game profiles. The Home feature rotates its game artwork and title together every 30 seconds. Pause and Next are available, and reduced motion preferences pause rotation initially.

Use Settings → Appearance to select Emerald Black or Wine Red Beige and enable or disable adaptive typography. A game profile can override its automatic font. These preferences are stored locally on the device.

## Font licenses

The bundled fonts come from the Google Fonts repository at the revision recorded in `apps/desktop/src/assets/fonts/manifest.json`. The directory includes each font's license and the manifest includes its SHA-256 and source. Permanent Marker uses the Apache License. The remaining bundled fonts use the SIL Open Font License.

Crazy Killer by The Font Emporium is listed as “100% Free” on [DaFont](https://www.dafont.com/crazy-killer.font), but the listing does not establish permission to redistribute the font inside GCC. GCC does not bundle it. If installed on the user's system, the Soulslike title style uses it; otherwise it uses bundled Permanent Marker.

`scripts/Fetch-DisplayFonts.ps1` records the pinned source and retrieves the bundled fonts and licenses. Updating the revision requires reviewing the licenses and updating the manifest.

Origami by Peter Fritzsche is available for personal, noncommercial use according to the [author's note on DaFont](https://www.dafont.com/origami.font). Other uses require contacting the author. GCC does not bundle Origami. If installed with the appropriate rights, it appears on the wordmark and on selected competitive and science fiction game titles. Orbitron is the bundled fallback.

Darkcastle, Metal Arhythmetic, Hackerchaos, Gobold Bold, Avalon and Toxico are optional installed fonts. Each has a bundled fallback. Their font files are not distributed with GCC.
