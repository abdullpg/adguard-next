/** Kolom tabel query log yang bisa disembunyikan. Domain selalu tampil. */
export type ColId = 'time' | 'client' | 'type' | 'answer' | 'status';

export const COLUMNS: { id: ColId; label: string; width: string }[] = [
  { id: 'time', label: 'Time', width: '80px' },
  { id: 'client', label: 'Client', width: '1.2fr' },
  { id: 'type', label: 'Type', width: '60px' },
  { id: 'answer', label: 'Answer', width: '1.4fr' },
  { id: 'status', label: 'Status', width: '190px' },
];

const KEY = 'sluice.querylog.hidden';

export const loadHidden = (): ColId[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((c) => COLUMNS.some((k) => k.id === c)) : [];
  } catch {
    return [];
  }
};

export const saveHidden = (hidden: ColId[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(hidden));
  } catch {
    // Pilihan tetap berlaku untuk sesi ini.
  }
};

/** Nilai grid-template-columns untuk kolom yang tampil; domain (2fr) ada di urutan ketiga. */
export const gridTemplate = (hidden: ColId[]) =>
  [...COLUMNS.slice(0, 2), { id: 'domain', width: '2fr' }, ...COLUMNS.slice(2)]
    .filter((c) => !hidden.includes(c.id as ColId))
    .map((c) => c.width)
    .join(' ');
