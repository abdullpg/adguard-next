/** Pilihan tema. "system" mengikuti pengaturan OS lewat prefers-color-scheme. */
export type Theme = 'system' | 'light' | 'dark';

const KEY = 'sluice.theme';
const THEMES: readonly Theme[] = ['system', 'light', 'dark'];

/** Membaca pilihan tersimpan. Penyimpanan bisa diblokir, jadi default "system". */
export const loadTheme = (): Theme => {
  try {
    const v = localStorage.getItem(KEY);
    return THEMES.includes(v as Theme) ? (v as Theme) : 'system';
  } catch {
    return 'system';
  }
};

/** Menerapkan tema ke <html>. Token di tokens.css membaca atribut ini. */
export const applyTheme = (theme: Theme) => {
  if (theme === 'system') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', theme);
  }
};

/** Menyimpan dan menerapkan tema. Jika penyimpanan gagal, tema tetap berlaku untuk sesi ini. */
export const setTheme = (theme: Theme) => {
  applyTheme(theme);
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Tidak apa-apa: pilihan hanya tidak diingat setelah halaman dimuat ulang.
  }
};
