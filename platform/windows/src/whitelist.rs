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
            "smss.exe",
            "csrss.exe",
            "wininit.exe",
            "services.exe",
            "lsass.exe",
            "svchost.exe",
            "winlogon.exe",
            "explorer.exe",
            "dwm.exe",
            "taskhostw.exe",
            "sihost.exe",
            "fontdrvhost.exe",
            "ctfmon.exe",
            "searchhost.exe",
            "startmenuexperiencehost.exe",
            "shellexperiencehost.exe",
            "textinputhost.exe",
        ];
        for exe in core_os {
            list.insert(exe.to_lowercase());
        }

        // 2. Audio & Input stacks
        let audio_input = [
            "audiodg.exe",
            "gameinputsvc.exe",
            "hidserv.exe",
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
            "nissrv.exe",
            "securityhealthservice.exe",
            "easyanticheat.exe",
            "easyanticheat_eos.exe",
            "battleye.exe",
            "beservice.exe",
            "vgtray.exe",
            "vgc.exe",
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

        Self {
            protected_executables: list,
        }
    }
}

impl ProcessWhitelist {
    pub fn is_protected(&self, exe_name: &str) -> bool {
        let normalized = exe_name.to_lowercase();
        self.protected_executables.contains(&normalized)
    }

    pub fn add_session_whitelist(&mut self, exe_name: &str) {
        self.protected_executables.insert(exe_name.to_lowercase());
    }
}
