//! Read-only selection of a rendering child of a verified game process.
use std::path::{Path, PathBuf};

#[derive(Debug, Clone)]
struct ProcessEntry {
    pid: u32,
    parent: u32,
    path: PathBuf,
    visible: bool,
}

fn normalized(path: &Path) -> String {
    std::fs::canonicalize(path)
        .unwrap_or_else(|_| path.to_path_buf())
        .to_string_lossy()
        .replace('/', "\\")
        .to_lowercase()
}

/// Match a foreground executable to an installed game without matching sibling folders.
fn matches_game(path: &Path, games: &[gcc_core::GameEntry]) -> bool {
    let executable = normalized(path);
    let name = executable.rsplit('\\').next().unwrap_or_default();
    if !name.ends_with(".exe")
        || [
            "launcher",
            "updater",
            "crashreport",
            "crashhandler",
            "webhelper",
            "easyanticheat",
            "uninstall",
            "setup",
            "overlay",
        ]
        .iter()
        .any(|part| name.contains(part))
    {
        return false;
    }
    games.iter().filter(|game| game.is_installed).any(|game| {
        let exact = match &game.launch_action {
            gcc_core::LaunchAction::Executable { path } => {
                normalized(Path::new(path)) == executable
            }
            _ => false,
        };
        exact
            || game
                .install_directory
                .as_deref()
                .filter(|dir| !dir.trim().is_empty())
                .is_some_and(|dir| {
                    let directory = normalized(Path::new(dir));
                    executable.starts_with(&format!("{}\\", directory.trim_end_matches('\\')))
                })
    })
}

#[cfg(target_os = "windows")]
pub fn foreground_game(games: &[gcc_core::GameEntry]) -> Option<u32> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId,
    };
    unsafe {
        let window = GetForegroundWindow();
        if window.is_null() {
            return None;
        }
        let mut pid = 0;
        GetWindowThreadProcessId(window, &mut pid);
        if pid == 0 || pid == std::process::id() {
            return None;
        }
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buffer = vec![0u16; 32768];
        let mut size = buffer.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut size);
        CloseHandle(handle);
        if ok == 0 {
            return None;
        }
        let path = PathBuf::from(String::from_utf16_lossy(&buffer[..size as usize]));
        matches_game(&path, games).then_some(pid)
    }
}

#[cfg(not(target_os = "windows"))]
pub fn foreground_game(_games: &[gcc_core::GameEntry]) -> Option<u32> {
    None
}

fn select_child(root: u32, entries: &[ProcessEntry], directory: &str) -> Option<u32> {
    let prefix = format!("{}\\", directory.trim_end_matches('\\'));
    entries
        .iter()
        .filter_map(|entry| {
            let path = normalized(&entry.path);
            if entry.pid == root || !path.starts_with(&prefix) {
                return None;
            }
            let name = entry.path.file_name()?.to_string_lossy().to_lowercase();
            let shipping = name.contains("-shipping");
            if !shipping && !entry.visible {
                return None;
            }
            let mut parent = entry.parent;
            let mut depth = 1;
            while parent != root && depth <= entries.len() {
                parent = entries.iter().find(|p| p.pid == parent)?.parent;
                depth += 1;
            }
            (parent == root).then_some(((shipping, entry.visible, depth), entry.pid))
        })
        .max_by_key(|(rank, _)| *rank)
        .map(|(_, pid)| pid)
}

#[cfg(target_os = "windows")]
pub fn rendering_child(root: u32) -> Option<u32> {
    use std::collections::HashSet;
    use windows_sys::Win32::Foundation::{CloseHandle, HWND, INVALID_HANDLE_VALUE, LPARAM};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, IsWindowVisible,
    };

    unsafe extern "system" fn collect_window(hwnd: HWND, data: LPARAM) -> i32 {
        if unsafe { IsWindowVisible(hwnd) } != 0 {
            let mut pid = 0;
            unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
            let visible = unsafe { &mut *(data as *mut HashSet<u32>) };
            visible.insert(pid);
        }
        1
    }

    fn image_path(pid: u32) -> Option<PathBuf> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return None;
            }
            let mut buffer = vec![0u16; 32768];
            let mut size = buffer.len() as u32;
            let ok = QueryFullProcessImageNameW(handle, 0, buffer.as_mut_ptr(), &mut size);
            CloseHandle(handle);
            (ok != 0).then(|| PathBuf::from(String::from_utf16_lossy(&buffer[..size as usize])))
        }
    }

    let root_path = image_path(root)?;
    let directory = normalized(root_path.parent()?);
    let root_created = platform_windows::get_process_creation_time(root)?;
    unsafe {
        let mut visible = HashSet::<u32>::new();
        EnumWindows(Some(collect_window), &mut visible as *mut _ as LPARAM);
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return None;
        }
        let mut entry = PROCESSENTRY32W::default();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut entries = Vec::new();
        let mut ok = Process32FirstW(snapshot, &mut entry);
        while ok != 0 {
            let pid = entry.th32ProcessID;
            // Preserve intermediate ancestors even if their image cannot be queried.
            let len = entry
                .szExeFile
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(entry.szExeFile.len());
            let name = String::from_utf16_lossy(&entry.szExeFile[..len]).to_lowercase();
            let path = if visible.contains(&pid) || name.contains("-shipping") {
                image_path(pid).unwrap_or_default()
            } else {
                PathBuf::new()
            };
            entries.push(ProcessEntry {
                pid,
                parent: entry.th32ParentProcessID,
                path,
                visible: visible.contains(&pid),
            });
            ok = Process32NextW(snapshot, &mut entry);
        }
        CloseHandle(snapshot);
        let pid = select_child(root, &entries, &directory)?;
        (platform_windows::get_process_creation_time(pid)? >= root_created).then_some(pid)
    }
}

#[cfg(not(target_os = "windows"))]
pub fn rendering_child(_root: u32) -> Option<u32> {
    None
}

#[cfg(target_os = "windows")]
pub fn visible_processes() -> Vec<(u32, String)> {
    use std::collections::HashSet;
    use windows_sys::Win32::Foundation::{CloseHandle, HWND, INVALID_HANDLE_VALUE, LPARAM};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, IsWindowVisible,
    };
    unsafe extern "system" fn collect(hwnd: HWND, data: LPARAM) -> i32 {
        if unsafe { IsWindowVisible(hwnd) } != 0 {
            let mut pid = 0;
            unsafe { GetWindowThreadProcessId(hwnd, &mut pid) };
            unsafe { &mut *(data as *mut HashSet<u32>) }.insert(pid);
        }
        1
    }
    unsafe {
        let mut visible = HashSet::<u32>::new();
        EnumWindows(Some(collect), &mut visible as *mut _ as LPARAM);
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return Vec::new();
        }
        let mut entry = PROCESSENTRY32W::default();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut result = Vec::new();
        let mut ok = Process32FirstW(snapshot, &mut entry);
        while ok != 0 {
            if visible.contains(&entry.th32ProcessID) {
                let len = entry
                    .szExeFile
                    .iter()
                    .position(|&c| c == 0)
                    .unwrap_or(entry.szExeFile.len());
                result.push((
                    entry.th32ProcessID,
                    String::from_utf16_lossy(&entry.szExeFile[..len]),
                ));
            }
            ok = Process32NextW(snapshot, &mut entry);
        }
        CloseHandle(snapshot);
        result.sort_by(|a, b| {
            a.1.to_lowercase()
                .cmp(&b.1.to_lowercase())
                .then(a.0.cmp(&b.0))
        });
        result
    }
}

#[cfg(not(target_os = "windows"))]
pub fn visible_processes() -> Vec<(u32, String)> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn foreground_matching_requires_an_installed_game_and_excludes_helpers() {
        let mut game = gcc_core::GameEntry {
            id: gcc_core::GameId::new(),
            provider_game_id: gcc_core::ProviderGameId::new(gcc_core::ProviderId::Steam, "123"),
            title: "Demo".into(),
            platform: gcc_core::PlatformId::Steam,
            launcher: None,
            launch_action: gcc_core::LaunchAction::Executable {
                path: r"C:\Games\Demo\game.exe".into(),
            },
            install_directory: Some(r"C:\Games\Demo".into()),
            launch_arguments: vec![],
            target: gcc_core::ExecutionTarget::NativeWindows,
            is_favorite: false,
            is_installed: true,
            legacy_ids: vec![],
            metadata: Default::default(),
        };
        assert!(matches_game(
            Path::new(r"C:\Games\Demo\bin\Game-Win64-Shipping.exe"),
            &[game.clone()]
        ));
        assert!(!matches_game(
            Path::new(r"C:\Games\DemoExtra\game.exe"),
            &[game.clone()]
        ));
        assert!(!matches_game(
            Path::new(r"C:\Games\Demo\launcher.exe"),
            &[game.clone()]
        ));
        game.is_installed = false;
        assert!(!matches_game(Path::new(r"C:\Games\Demo\game.exe"), &[game]));
    }

    #[test]
    fn selects_only_rendering_descendants_inside_the_game_directory() {
        let entry = |pid, parent, path: &str, visible| ProcessEntry {
            pid,
            parent,
            path: PathBuf::from(path),
            visible,
        };
        let entries = vec![
            entry(2, 1, r"C:\Games\Demo\launcher.exe", false),
            entry(3, 2, r"C:\Games\Demo\bin\Game-Shipping.exe", true),
            entry(4, 1, r"C:\Games\Demo\Other-Shipping.exe", true),
            entry(5, 1, r"C:\Games\DemoExtra\Other-Shipping.exe", true),
        ];
        assert_eq!(
            select_child(1, &entries, &normalized(Path::new(r"C:\Games\Demo"))),
            Some(3)
        );
        assert_eq!(
            select_child(9, &entries, &normalized(Path::new(r"C:\Games\Demo"))),
            None
        );
    }
}
