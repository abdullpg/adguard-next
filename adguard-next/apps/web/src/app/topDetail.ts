import { createSignal } from 'solid-js';
import { navigate } from './router';

export type TopDetail = {
  title: string;
  rows: { label: string; value: number }[];
  mono?: boolean;
  tone?: 'primary' | 'error';
};

/** Data daftar lengkap yang sedang dibuka. Diisi sebelum pindah ke halaman #/top. */
const [detail, setDetail] = createSignal<TopDetail | null>(null);

export const topDetail = detail;

/** Membuka daftar lengkap. Halaman #/top membaca data ini. */
export const openTopDetail = (next: TopDetail) => {
  setDetail(next);
  navigate('top');
};
