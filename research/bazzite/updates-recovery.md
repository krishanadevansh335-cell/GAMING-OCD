# Bazzite Updates & Recovery vs Windows 11

- **Source Evidence:** `Justfile`, `just_scripts/`, `Containerfile`, `cosign.pub` (`b42cdec64f91b8218ff710724099cce6245805e0`)

## 1. Bazzite Atomic Updates & Rollback
- Bazzite updates via `rpm-ostree` / `bootc` (`ujust update`), staging a new signed deployment alongside the previous one; GRUB/BLS lets users boot the previous known-good OS image if an update fails.

## 2. Honest Windows 11 Equivalents
- **OS-Level Recovery:** Handled by Windows Update, System Restore Points, and Windows Recovery Environment (WinRE) — **not** by `GAMING-OCD`.
- **Application-Level Recovery (`GAMING-OCD`):** Never claim application-level rollback equals an OS rollback. `GAMING-OCD` provides **transaction-safe session recovery** (`%LOCALAPPDATA%\gaming-ocd\suspended_session.lock` + future power/NVAPI pre-mutation snapshots) so crashes restore background processes and power states cleanly.
