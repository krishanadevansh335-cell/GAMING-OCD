use crate::config::GameModeConfig;
use std::collections::HashSet;

#[derive(Debug, Clone)]
pub struct ProcessWhitelist {
    /// Case-insensitive executable names that must NEVER be suspended
    protected_executables: HashSet<String>,
}

impl Default for ProcessWhitelist {
    fn default() -> Self {
        let mut list = HashSet::new();

        // 1. Critical Windows OS & Shell components
        let core_os = [
            "system",
            "secure system",
            "registry",
            "memory compression",
            "smss.exe",
            "csrss.exe",
            "wininit.exe",
            "services.exe",
            "lsass.exe",
            "lsaiso.exe",
            "ngciso.exe",
            "svchost.exe",
            "winlogon.exe",
            "explorer.exe",
            "dwm.exe",
            "taskhostw.exe",
            "sihost.exe",
            "shellhost.exe",
            "applicationframehost.exe",
            "fontdrvhost.exe",
            "ctfmon.exe",
            "searchhost.exe",
            "startmenuexperiencehost.exe",
            "shellexperiencehost.exe",
            "textinputhost.exe",
            "conhost.exe",
            "runtimebroker.exe",
            "wudfhost.exe",
            "dashost.exe",
            "wlanext.exe",
        ];
        for exe in core_os {
            list.insert(exe.to_lowercase());
        }

        // 2. Audio, Network & Input stacks
        let audio_input = [
            "audiodg.exe",
            "rtkauduservice64.exe",
            "intelaudioservice.exe",
            "dtsapo4service.exe",
            "gameinputsvc.exe",
            "gameinputredistservice.exe",
            "gameinputrawinputproxy.exe",
            "hidserv.exe",
            "killernetworkservice.exe",
        ];
        for exe in audio_input {
            list.insert(exe.to_lowercase());
        }

        // 3. GPU Drivers & Control Services (NVIDIA & Intel)
        let gpu_services = [
            "nvcontainer.exe",
            "nvdisplay.container.exe",
            "nvsphelper64.exe",
            "nvidia share.exe",
            "igfxem.exe",
            "igfxcuiservice.exe",
            "igfxtray.exe",
        ];
        for exe in gpu_services {
            list.insert(exe.to_lowercase());
        }

        // 4. Security, Antivirus & Anticheat processes
        let security_anticheat = [
            "msmpeng.exe",
            "mpdefendercoreservice.exe",
            "defendersessionhelper.exe",
            "defenderaiplatformhost.exe",
            "nissrv.exe",
            "securityhealthservice.exe",
            "securityhealthsystray.exe",
            "smartscreen.exe",
            "easyanticheat.exe",
            "easyanticheat_eos.exe",
            "battleye.exe",
            "beservice.exe",
            "vgtray.exe",
            "vgc.exe",
            "eaanticheat.gameservice.exe",
            "eaanticheat.gameservicelauncher.exe",
            "discordsystemhelper.exe",
        ];
        for exe in security_anticheat {
            list.insert(exe.to_lowercase());
        }

        // 5. Gaming-OCD self processes
        let self_tools = [
            "gaming-ocd.exe",
            "gaming-ocd-desktop.exe",
            "gcc-gamemode.exe",
            "cargo.exe",
            "rustc.exe",
        ];
        for exe in self_tools {
            list.insert(exe.to_lowercase());
        }

        // 6. Load persistent keep_running from user config (fallback to defaults)
        let config = GameModeConfig::load_or_create().unwrap_or_default();
        for exe in config.keep_running {
            let trimmed = exe.trim().to_lowercase();
            if !trimmed.is_empty() {
                list.insert(trimmed);
            }
        }

        Self {
            protected_executables: list,
        }
    }
}

impl ProcessWhitelist {
    /// Reloads persistent `keep_running` entries from disk so user config edits
    /// take effect on the next session without rebuilding.
    pub fn reload_user_config(&mut self) {
        if let Ok(config) = GameModeConfig::load_or_create() {
            for exe in config.keep_running {
                let trimmed = exe.trim().to_lowercase();
                if !trimmed.is_empty() {
                    self.protected_executables.insert(trimmed);
                }
            }
        }
    }

    pub fn is_protected(&self, exe_name: &str) -> bool {
        let normalized = exe_name.to_lowercase();
        self.protected_executables.contains(&normalized)
    }

    pub fn add_session_whitelist(&mut self, exe_name: &str) {
        let normalized = exe_name.trim().to_lowercase();
        if !normalized.is_empty() {
            self.protected_executables.insert(normalized);
        }
    }
}
