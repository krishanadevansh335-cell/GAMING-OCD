import { create } from 'zustand';

const KEY = 'gcc.local-username';

interface LocalProfileState {
  username: string;
  saveUsername: (username: string) => string | null;
}

function readUsername(): string {
  try { return localStorage.getItem(KEY)?.trim() ?? ''; }
  catch { return ''; }
}

export const useLocalProfileStore = create<LocalProfileState>(set => ({
  username: readUsername(),
  saveUsername: username => {
    const value = username.trim();
    if (!/^[A-Za-z0-9_-]{3,32}$/.test(value)) {
      return 'Use 3–32 letters, numbers, underscores, or hyphens.';
    }
    try {
      localStorage.setItem(KEY, value);
      set({ username: value });
      return null;
    } catch {
      return 'Could not save the local username on this device.';
    }
  },
}));
