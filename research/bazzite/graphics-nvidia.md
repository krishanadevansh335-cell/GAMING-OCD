# Bazzite NVIDIA & Graphics Architecture

- **Source Evidence:** `build_files/bazzite-nvidia/`, `system_files/nvidia/` (`nvidia-deck.conf`, `nvidia-power.conf`, `80-nvidia-pm.rules`, `ublue-nvctk-cdi.service`, `dlss-swapper`, `95-bazzite-nvidia.just`) (`b42cdec64f91b8218ff710724099cce6245805e0`)

## 1. Bazzite Graphics Stack
- **NVIDIA Integration:** Separate `bazzite-nvidia` OCI image pre-installs signed NVIDIA kernel modules (`akmod-nvidia`), power rules (`80-nvidia-pm.rules`, `nvidia-power.conf`), and Flatpak runtime sync services (`ublue-nvidia-flatpak-runtime-sync.service`).
- **Translation Layers:** Uses **DXVK** (D3D9/10/11 → Vulkan) and **VKD3D-Proton** (D3D12 → Vulkan) via Proton, plus Gamescope for HDR/VRR on Wayland.

## 2. Windows 11 Equivalents (Primary Target)
- **No Proton/DXVK Needed:** Windows 11 executes Direct3D 9/11/12 and Vulkan natively through the NVIDIA Windows WDDM driver.
- **Consumer GPU Control & Telemetry:** Use **NVAPI** (not datacenter NVML) to query RTX 4070 Laptop GPU clocks/temps/power and request max performance mode during a session.
- **Display / HDR / VRR:** Query DXGI (`IDXGIFactory` / `IDXGIOutput6`) and Windows DisplayConfig APIs (`DisplayConfigGetDeviceInfo`) for HDR and VRR status without modifying or installing drivers.
