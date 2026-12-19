use gcc_core::{ExecutionTarget, GameEntry, PlatformId, Result};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

mod stores;
pub use stores::{scan_installed_games, EpicScanner, HeroicScanner};

pub trait GameScanner: Send + Sync {
    fn platform(&self) -> PlatformId;
    fn scan(&self) -> Result<Vec<GameEntry>>;
}

pub struct SteamScanner;

impl GameScanner for SteamScanner {
    fn platform(&self) -> PlatformId {
        PlatformId::Steam
    }

    fn scan(&self) -> Result<Vec<GameEntry>> {
        let mut games = Vec::new();
        let mut seen_appids = HashSet::new();

        let library_roots = Self::discover_library_roots();
        for root in library_roots {
            let steamapps = root.join("steamapps");
            if !steamapps.is_dir() {
                continue;
            }

            let Ok(entries) = fs::read_dir(&steamapps) else {
                continue;
            };

            for entry in entries.flatten() {
                let path = entry.path();
                let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };

                if !file_name.starts_with("appmanifest_") || !file_name.ends_with(".acf") {
                    continue;
                }

                if let Some(game) = Self::parse_appmanifest(&path, &steamapps) {
                    if seen_appids.insert(game.id.clone()) {
                        games.push(game);
                    }
                }
            }
        }

        games.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
        Ok(games)
    }
}

impl SteamScanner {
    /// Finds the primary Steam installation folder and parses `libraryfolders.vdf`
    /// to collect all Steam library roots on the machine.
    pub fn discover_library_roots() -> Vec<PathBuf> {
        let mut roots = Vec::new();
        let mut seen = HashSet::new();

        if let Some(steam_root) = Self::find_steam_root() {
            let vdf_path = steam_root.join("steamapps").join("libraryfolders.vdf");
            if vdf_path.is_file() {
                if let Ok(content) = fs::read_to_string(&vdf_path) {
                    for lib_path in Self::parse_library_folders_vdf(&content) {
                        let normalized = lib_path.to_string_lossy().to_lowercase();
                        if lib_path.is_dir() && seen.insert(normalized) {
                            roots.push(lib_path);
                        }
                    }
                }
            }

            let root_key = steam_root.to_string_lossy().to_lowercase();
            if steam_root.is_dir() && seen.insert(root_key) {
                roots.push(steam_root);
            }
        }

        roots
    }

    fn find_steam_root() -> Option<PathBuf> {
        #[cfg(target_os = "windows")]
        {
            // Query HKCU\Software\Valve\Steam\SteamPath via reg.exe
            if let Ok(output) = std::process::Command::new("reg")
                .args(["query", r"HKCU\Software\Valve\Steam", "/v", "SteamPath"])
                .output()
            {
                if output.status.success() {
                    let stdout = String::from_utf8_lossy(&output.stdout);
                    for line in stdout.lines() {
                        if line.contains("SteamPath") {
                            if let Some(idx) = line.find("REG_SZ") {
                                let raw_path = line[idx + "REG_SZ".len()..].trim();
                                let candidate = PathBuf::from(raw_path.replace('/', "\\"));
                                if candidate.is_dir() {
                                    return Some(candidate);
                                }
                            }
                        }
                    }
                }
            }

            // Common fallback locations on Windows
            for fallback in [
                r"C:\Program Files (x86)\Steam",
                r"C:\Program Files\Steam",
                r"C:\Steam",
            ] {
                let p = PathBuf::from(fallback);
                if p.is_dir() {
                    return Some(p);
                }
            }
        }

        #[cfg(not(target_os = "windows"))]
        {
            if let Ok(home) = std::env::var("HOME") {
                for rel in [
                    ".local/share/Steam",
                    ".steam/steam",
                    ".var/app/com.valvesoftware.Steam/data/Steam",
                ] {
                    let p = PathBuf::from(&home).join(rel);
                    if p.is_dir() {
                        return Some(p);
                    }
                }
            }
        }

        None
    }

    fn parse_library_folders_vdf(content: &str) -> Vec<PathBuf> {
        let mut paths = Vec::new();
        for line in content.lines() {
            if let Some((key, val)) = Self::parse_vdf_kv(line) {
                if key.eq_ignore_ascii_case("path") {
                    let unescaped = val.replace("\\\\", "\\");
                    paths.push(PathBuf::from(unescaped));
                }
            }
        }
        paths
    }

    fn parse_appmanifest(manifest_path: &Path, steamapps_dir: &Path) -> Option<GameEntry> {
        let content = fs::read_to_string(manifest_path).ok()?;

        let mut appid = None;
        let mut name = None;
        let mut installdir = None;

        for line in content.lines() {
            if let Some((key, val)) = Self::parse_vdf_kv(line) {
                match key.to_ascii_lowercase().as_str() {
                    "appid" => appid = Some(val),
                    "name" => name = Some(val),
                    "installdir" => installdir = Some(val),
                    _ => {}
                }
            }
        }

        let appid = appid?;
        // Filter out Steamworks Common Redistributables (228980)
        if appid == "228980" {
            return None;
        }

        let title = name.unwrap_or_else(|| format!("Steam App {}", appid));
        let install_path = installdir.map(|d| steamapps_dir.join("common").join(d));

        // Only include titles whose install directory actually exists on disk
        let valid_install_dir = install_path.filter(|p| p.is_dir());
        valid_install_dir.as_ref()?;

        let target = if cfg!(target_os = "windows") {
            ExecutionTarget::NativeWindows
        } else {
            ExecutionTarget::NativeLinux
        };

        Some(GameEntry {
            id: format!("steam_{}", appid),
            title,
            platform: PlatformId::Steam,
            executable_path: Some(format!("steam://rungameid/{}", appid)),
            install_directory: valid_install_dir.map(|p| p.to_string_lossy().into_owned()),
            launch_arguments: vec![],
            target,
            is_favorite: false,
            banner_image: None,
        })
    }

    fn parse_vdf_kv(line: &str) -> Option<(String, String)> {
        let mut parts = Vec::new();
        let mut in_quotes = false;
        let mut current = String::new();
        let mut chars = line.chars().peekable();

        while let Some(c) = chars.next() {
            match c {
                '"' => {
                    if in_quotes {
                        parts.push(std::mem::take(&mut current));
                        in_quotes = false;
                        if parts.len() == 2 {
                            break;
                        }
                    } else {
                        in_quotes = true;
                    }
                }
                '\\' if in_quotes => {
                    if let Some(next) = chars.next() {
                        current.push('\\');
                        current.push(next);
                    }
                }
                _ if in_quotes => current.push(c),
                _ => {}
            }
        }

        if parts.len() == 2 {
            Some((parts.remove(0), parts.remove(0)))
        } else {
            None
        }
    }
}

/// Discovers candidate `.exe` filenames inside a game's installation directory
/// (depth up to 2 subdirectories), ignoring uninstallers and redistributables.
pub fn discover_game_executables(install_dir: &Path) -> Vec<String> {
    let mut exes = Vec::new();
    collect_exes(install_dir, 0, 2, &mut exes);
    exes
}

fn collect_exes(dir: &Path, depth: usize, max_depth: usize, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() && depth < max_depth {
            collect_exes(&path, depth + 1, max_depth, out);
        } else if path.is_file() {
            if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                if ext.eq_ignore_ascii_case("exe") {
                    if let Some(fname) = path.file_name().and_then(|n| n.to_str()) {
                        let lower = fname.to_lowercase();
                        let skip = lower.contains("unins")
                            || lower.contains("crash")
                            || lower.contains("redist")
                            || lower.contains("vcredist")
                            || lower.contains("dxsetup")
                            || lower.contains("dotnet")
                            || lower.contains("install");
                        if !skip && !out.iter().any(|x| x.eq_ignore_ascii_case(fname)) {
                            out.push(fname.to_string());
                        }
                    }
                }
            }
        }
    }
}
