export type DevicePreferences = { preferredPad: string; deadzone: number };
const KEY = 'onyx.devicePreferences.v1';
export function readDevicePreferences(): DevicePreferences {
  try {
    const data = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { preferredPad: typeof data.preferredPad === 'string' ? data.preferredPad : '',
      deadzone: typeof data.deadzone === 'number' && data.deadzone >= .2 && data.deadzone <= .9 ? data.deadzone : .6 };
  } catch { return { preferredPad: '', deadzone: .6 }; }
}
export function saveDevicePreferences(value: DevicePreferences) {
  try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* Storage may be disabled. */ }
}
export function preferredGamepad(pads: (Gamepad | null)[], preferred: string): Gamepad | undefined {
  return pads.find(p => p?.connected && p.id === preferred) ?? pads.find(p => p?.connected) ?? undefined;
}
