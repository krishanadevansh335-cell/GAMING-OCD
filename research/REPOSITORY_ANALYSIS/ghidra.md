# Repository Analysis: Ghidra (`NationalSecurityAgency/ghidra`)

- **Canonical URL:** `https://github.com/NationalSecurityAgency/ghidra`
- **Default Branch / Inspected Commit SHA:** `master` @ `b2b967da6b491552087811de71071ac57004a685`
- **License:** `Apache-2.0` core ([LICENSE](https://github.com/NationalSecurityAgency/ghidra/blob/b2b967da6b491552087811de71071ac57004a685/LICENSE)) + `GPL/` & `licenses/` third-party notices (mixed-license repo)
- **Classification:** `F. OPTIONAL_COMPANION` (standalone developer static analysis tool; never bundled in GCC)

---

## 1. What the Project Does
Ghidra is NSA's open-source software reverse engineering (SRE) suite providing disassembly, assembly, decompilation (C++ native decompiler engine), graphing, and scripting (`analyzeHeadless`) across x86/x64/ARM architectures.

## 2. Actual Architecture
Java + C++ Gradle multi-project build (`settings.gradle`, `build.gradle`):
- **`Ghidra/`**: Core SRE framework (`Framework/`, `Features/Decompiler/`, `Processors/`, `Debug/`).
- **`GhidraBuild/`**: Build and packaging scripts.
- **`GPL/`**: Separate GPL-licensed extensions/modules (isolated from Apache-2.0 core).

## 3. How Main Features Work Internally
- **Sleigh & P-Code:** Translates machine instructions into processor-agnostic P-Code intermediate representation, then runs dataflow/type recovery in the C++ decompiler to emit C-like pseudocode.
- **Headless Mode (`analyzeHeadless`):** Enables automated batch/scripted binary analysis and is the backend used by `morluto/rea`'s `ReaGhidraBridge.java`.

## 4. Important Source Directories & Files
- `build.gradle`, `settings.gradle`, `gradle.properties` — Gradle build configuration.
- `Ghidra/Features/Decompiler/` — C++ decompiler source.
- `GPL/` & `licenses/` — Isolated GPL components and third-party licenses.
- `DevGuide.md`, `SECURITY.md`.

## 5. Main Dependencies
- JDK (Java 21+), Gradle, C++ compiler (for native decompiler binary), Python/PyGhidra (optional).

## 6. Communication Mechanisms
- Swing GUI, headless CLI (`analyzeHeadless`), or JVM/socket bridges (e.g. REA's `ReaGhidraBridge.java`).

## 7. Security & Permission Requirements
- Runs as normal user; parses untrusted binaries — never confuse decompiled pseudocode with authoritative source code, and never use on anti-cheat/DRM binaries.

## 8. License Implications
- **Mixed License (`Apache-2.0` + `GPL`):** Core is Apache-2.0, while `GPL/` contains copyleft modules. Irrelevant to GCC runtime because Ghidra is strictly an external developer tool.

## 9. Useful GCC Features
- Offline developer tool for inspecting closed-source Windows helper DLLs or vendor utilities when documentation is missing (only when source is unavailable and legally permissible).

## 10. Recommended Integration Assessment (`F. OPTIONAL_COMPANION`)
- **Benefit:** Essential developer SRE tool when native binary inspection is genuinely required.
- **Complexity:** High if automated (requires JDK + Gradle/release install + REA bridge).
- **Dependencies:** Java JDK.
- **License / Security Implications:** External developer tool only; zero runtime risk to GCC.
- **Maintenance Burden / Performance Overhead:** None in GCC.
- **Windows / Linux Compatibility:** Cross-platform.
- **Testing Requirements:** N/A for GCC runtime.

## 11. What Should Not Be Copied
- Any Ghidra Java/C++ code or GPL modules into `GAMING-OCD`.

## 12. Known Limitations
- Heavyweight (requires JDK); overkill for open-source projects where source code is already available.

## 13. Evidence & Source References
- `https://github.com/NationalSecurityAgency/ghidra` @ `b2b967da6b491552087811de71071ac57004a685` (`master`)
- Inspected files: `LICENSE`, `NOTICE`, `GPL/`, `Ghidra/`, `build.gradle`
