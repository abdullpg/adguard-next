/**
 * Pola perubahan konfigurasi yang aman: draft -> applying -> applied | failed.
 * Status hanya berubah mengikuti jawaban backend; tidak ada "berhasil" sebelum respons datang.
 */
export type ApplyPhase = 'clean' | 'draft' | 'applying' | 'applied' | 'failed';

export type FieldChange = { label: string; before: string; after: string };

export type LastResult = { kind: 'applied' | 'failed'; sig: string } | null;

/** Daftar field yang berbeda. Nilai dibandingkan sebagai teks supaya "8080" dan 8080 dianggap sama. */
export const diffFields = <T extends Record<string, string>>(
  before: T,
  after: T,
  labels: Record<keyof T, string>,
): FieldChange[] =>
  (Object.keys(labels) as (keyof T)[])
    .filter((k) => before[k] !== after[k])
    .map((k) => ({ label: labels[k], before: before[k] || '(empty)', after: after[k] || '(empty)' }));

/** Selisih dua daftar (urutan tidak dihitung): yang ditambah dan yang dihapus. */
export const diffSets = (
  before: string[],
  after: string[],
  labels: { added: string; removed: string },
): FieldChange[] => {
  const b = new Set(before);
  const a = new Set(after);

  return [
    ...[...b].filter((x) => !a.has(x)).map((x) => ({ label: labels.removed, before: x, after: '(removed)' })),
    ...[...a].filter((x) => !b.has(x)).map((x) => ({ label: labels.added, before: '(none)', after: x })),
  ];
};

export const signature = (changes: FieldChange[]) => JSON.stringify(changes);

/**
 * Menurunkan fase dari data, tanpa state tersembunyi:
 * - sedang mengirim -> applying
 * - tidak ada perbedaan -> applied (baru saja berhasil) atau clean
 * - ada perbedaan yang sama dengan percobaan terakhir yang gagal -> failed
 * - selain itu -> draft (pengguna mengubah lagi setelah gagal juga kembali ke draft)
 */
export const derivePhase = (changes: FieldChange[], applying: boolean, last: LastResult): ApplyPhase => {
  if (applying) return 'applying';
  if (changes.length === 0) return last?.kind === 'applied' ? 'applied' : 'clean';
  if (last?.kind === 'failed' && last.sig === signature(changes)) return 'failed';

  return 'draft';
};

export const PHASE_LABEL: Record<ApplyPhase, string> = {
  clean: 'Up to date',
  draft: 'Unsaved changes',
  applying: 'Applying…',
  applied: 'Applied',
  failed: 'Failed',
};

/** Pesan galat yang bisa ditindaklanjuti, tanpa membocorkan isi respons mentah yang terlalu panjang. */
export const errorText = (err: unknown, fallback: string) => {
  const m = err instanceof Error ? err.message.trim() : '';

  return m ? `${fallback} ${m.slice(0, 300)}` : fallback;
};
