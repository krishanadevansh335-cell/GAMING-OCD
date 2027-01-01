# ONYX audio processing

Open **Audio → Processing** to configure the microphone EQ, gate and compressor. The Voice and Streaming presets are editable starting points. Processing is off by default and applies to ONYX voice calls when enabled.

Microphone monitoring and routing start only after an explicit click. Monitoring uses the selected speaker output. Routing sends the local microphone chain to the chosen installed output endpoint, including a virtual cable when one is installed. Both stop when leaving the Processing page. Use headphones to avoid feedback.

**Audio → System Mixer** can save and apply a streaming mix profile containing the current Windows audio-session levels and ONYX microphone processing settings. Only uniquely matched sessions still present are restored. Configure OBS sources separately in OBS.

Device enumeration and output selection depend on runtime permissions and WebView support. ONYX does not install virtual audio drivers or change routing for other applications. Live microphone, call and virtual-cable testing requires suitable devices and a running voice service.
