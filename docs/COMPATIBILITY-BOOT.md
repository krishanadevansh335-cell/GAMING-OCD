# Compatibility and boot handoff

ProtonDB summary lookups are restricted to games with a Steam app ID. ONYX caches the tier, source URL and check time in SQLite. Summary tiers do not establish a specific Proton version or Windows-only support.

The compatibility page accepts user-reviewed ProtonDB evidence for a version, Windows requirement or anti-cheat compatibility. The user must review the report and provide its game page URL. ONYX validates the URL and stores the assertion with its source and timestamp. It does not independently verify the report's contents. Recommendations remain unknown when evidence is insufficient.

Settings offers a confirmed restart into the other detected OS. Windows requires access to the firmware BCD store and a unique Bazzite-labelled entry. Bazzite requires systemd-boot and its automatically discovered Windows entry. Existing one-time selections are protected where detectable. Unsupported firmware, insufficient permissions and unrecognized Windows output require using the firmware boot menu. ONYX does not change the persistent default boot order.

Boot changes can trigger BitLocker recovery. Save work and ensure recovery information is available before restarting. Live boot transitions require testing on a configured dual-boot machine.

## Interface references

- [Microsoft BCDEdit boot sequence](https://learn.microsoft.com/en-us/windows-hardware/drivers/devtest/bcdedit--bootsequence)
- [systemd bootctl](https://www.freedesktop.org/software/systemd/man/258/bootctl.html)
- [systemctl reboot](https://www.freedesktop.org/software/systemd/man/latest/systemctl.html)
