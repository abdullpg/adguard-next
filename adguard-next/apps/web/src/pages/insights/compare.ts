const HOUR = 3600000;

/** Teks durasi pendek: "1 hour", "24 hours", "7 days". */
export const humanDuration = (ms: number): string => {
  const h = Math.round(ms / HOUR);
  if (h >= 48 && h % 24 === 0) return `${h / 24} days`;

  return h === 1 ? '1 hour' : `${h} hours`;
};

/**
 * Perbandingan butuh dua jendela berurutan, jadi retensi statistik harus
 * minimal dua kali panjang jendela. Mengembalikan pesan bila tidak cukup.
 */
export const retentionProblem = (retentionMs: number, windowMs: number): string | null => {
  if (!(retentionMs > 0) || retentionMs >= windowMs * 2) return null;

  return `Statistics are kept for ${humanDuration(retentionMs)}, but comparing the last ${humanDuration(windowMs)} with the period before it needs ${humanDuration(windowMs * 2)}. Increase the statistics retention, or pick a shorter window.`;
};

/** Persentase perubahan, atau null bila periode sebelumnya kosong (tidak ada dasar pembanding). */
export const deltaText = (previous: number, pct: number): string | null => {
  if (previous <= 0) return null;

  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
};
