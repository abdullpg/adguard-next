/** Kerapatan tampilan. Token --density-* di tokens.css membaca atribut data-density. */
export type Density = 'comfortable' | 'compact';

const KEY = 'sluice.density';
export const DENSITIES: readonly Density[] = ['comfortable', 'compact'];

export const loadDensity = (): Density => {
  try {
    const v = localStorage.getItem(KEY);
    return DENSITIES.includes(v as Density) ? (v as Density) : 'comfortable';
  } catch {
    return 'comfortable';
  }
};

export const applyDensity = (d: Density) => {
  if (d === 'comfortable') document.documentElement.removeAttribute('data-density');
  else document.documentElement.setAttribute('data-density', d);
};

export const setDensity = (d: Density) => {
  applyDensity(d);
  try {
    localStorage.setItem(KEY, d);
  } catch {
    // Pilihan tetap berlaku untuk sesi ini walau tidak bisa disimpan.
  }
};
