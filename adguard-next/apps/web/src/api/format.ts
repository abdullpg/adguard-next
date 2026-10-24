import type { TopEntry } from '@adguard/api-client';

/** Ubah daftar top-N dari API ({ domain: hitungan }) menjadi baris yang bisa ditampilkan. */
export const toRows = (entries: TopEntry[] | null | undefined) =>
  (entries ?? []).map((entry) => {
    const [label, value] = Object.entries(entry)[0] ?? ['', 0];
    return { label, value };
  });

export const formatNumber = (n: number) => n.toLocaleString();

/** Rasio blokir dalam persen dengan satu desimal. */
export const blockRate = (blocked: number, total: number) => (total > 0 ? `${((blocked / total) * 100).toFixed(1)}%` : '0%');

/** Nilai rata-rata milidetik dengan satu desimal. */
export const ms = (value: number) => `${value.toFixed(1)} ms`;

/** Backend stats memberi durasi dalam detik. */
export const secondsAsMs = (value: number) => ms(value * 1000);
