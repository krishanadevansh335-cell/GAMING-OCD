# Ghidra Investigation Report (`NationalSecurityAgency/ghidra`)

- **Inspected Repository:** `https://github.com/NationalSecurityAgency/ghidra` (`master` @ `b2b967da6b491552087811de71071ac57004a685`)
- **Local Tooling Check:** `ghidra` / `analyzeHeadless` and JDK are **not installed** on this host.

---

## 1. Architecture & Capabilities Inspected in Source
- **Core SRE Engine (`Ghidra/Framework/`, `Ghidra/Processors/`):** Processor specifications (Sleigh) translate x86/x64/ARM machine code into P-Code IR.
- **Native C++ Decompiler (`Ghidra/Features/Decompiler/`):** Performs control-flow and type recovery to emit C-like pseudocode.
- **Build & Licensing (`build.gradle`, `LICENSE`, `GPL/`):** Core is `Apache-2.0`; optional extensions in `GPL/` are separated to preserve license boundaries.

## 2. Role in GAMING-OCD Research
- **Not Needed for Open-Source Repos:** All 20 target repositories have full source available.
- **When Needed Later:** Use Ghidra `analyzeHeadless` (optionally bridged via `morluto/rea`'s `ReaGhidraBridge.java`) **only** when inspecting compiled vendor DLLs/binaries lacking public headers (e.g., verifying exported ordinal/function signatures of a hardware vendor DLL).
- **Evidence Standard:** Never treat decompiled pseudocode as authoritative source; corroborate against exported symbol tables, strings, and observed runtime behavior in isolated environments.
