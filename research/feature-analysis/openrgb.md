# Feature Analysis: OpenRGB (`CalcProgrammer1/OpenRGB`)

- **Canonical URL:** `https://github.com/CalcProgrammer1/OpenRGB`
- **Branch / Commit SHA:** `master` @ `1ab8f473749adedc3c1d144fd6bc6db534ac6920`
- **License:** `GPL-2.0` (`LICENSE`)
- **Windows Classification:** `WINDOWS_NATIVE` / `CROSS_PLATFORM`
- **Integration Method:** `B. OFFICIAL_INTEGRATION` (Optional TCP SDK `127.0.0.1:6742`)

---

## 1. Repository Purpose & Architecture
Cross-platform C++/Qt RGB lighting controller (`Controllers/`, `i2c_smbus/`, `hidapi_wrapper/`, `Network/`, `qt/`).

## 2. Integration Mechanism for GAMING-OCD
- Treat RGB as **strictly optional** (Later Release).
- If enabled, connect as a TCP client to OpenRGB's local SDK server (`127.0.0.1:6742`) to switch lighting profiles per game without embedding `i2c_smbus` / SMBus drivers or linking `GPL-2.0` C++ controller code.
- **Permissions:** Direct SMBus/RAM RGB probing in OpenRGB often requires admin/InpOut32 on Windows; delegating to the user's standalone OpenRGB daemon keeps `GAMING-OCD` unprivileged.
