import { createSignal } from 'solid-js';

/** Whether the Settings dialog is open. Settings is a popup, not a sidebar page. */
const [open, setOpen] = createSignal(false);

export const settingsOpen = open;
export const openSettings = () => setOpen(true);
export const closeSettings = () => setOpen(false);

/** Ukuran jendela Settings: tetap per pilihan, tidak berubah mengikuti isi. */
export type WindowSize = 'compact' | 'default' | 'large';

export const WINDOW_SIZES: Record<WindowSize, { width: number; height: number }> = {
  compact: { width: 720, height: 540 },
  default: { width: 880, height: 640 },
  large: { width: 1100, height: 780 },
};

const KEY = 'sluice.settings.size';

const load = (): WindowSize => {
  try {
    const v = localStorage.getItem(KEY);
    return v && v in WINDOW_SIZES ? (v as WindowSize) : 'default';
  } catch {
    return 'default';
  }
};

const [size, setSizeSignal] = createSignal<WindowSize>(load());

export const windowSize = size;
export const setWindowSize = (s: WindowSize) => {
  setSizeSignal(s);
  try {
    localStorage.setItem(KEY, s);
  } catch {
    // Pilihan tetap berlaku untuk sesi ini.
  }
};
