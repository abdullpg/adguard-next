import { api, type Anomaly } from '@adguard/api-client';

const KEY = 'sluice.notify';
const SEEN_KEY = 'sluice.notify.seen';

/** Pengaturan notifikasi tersimpan di browser. Default mati. */
export const loadNotify = (): boolean => {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
};

export const saveNotify = (on: boolean) => {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Tidak apa-apa: pilihan hanya tidak diingat setelah muat ulang.
  }
};

/** Meminta izin notifikasi browser. Mengembalikan true jika diizinkan. */
export const requestPermission = async (): Promise<boolean> => {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
};

const loadSeen = (): Set<string> => {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(SEEN_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
};

const saveSeen = (seen: Set<string>) => {
  try {
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-500)));
  } catch {
    // Tanpa penyimpanan, domain bisa dilaporkan lagi setelah muat ulang.
  }
};

/**
 * Memeriksa anomali dan mengembalikan yang baru (belum pernah dilaporkan di sesi ini).
 * Hanya kandidat dengan skor cukup tinggi yang dilaporkan, supaya tidak berisik.
 */
export const findNewAnomalies = async (): Promise<Anomaly[]> => {
  const { anomalies } = await api.anomalies(3600000);
  const seen = loadSeen();
  const fresh = anomalies.filter((a) => a.score >= 0.5 && !seen.has(a.domain));
  fresh.forEach((a) => seen.add(a.domain));
  saveSeen(seen);
  return fresh;
};

/** Menampilkan notifikasi browser untuk anomali baru, bila diizinkan. */
export const notifyAnomalies = (items: Anomaly[]) => {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  for (const a of items.slice(0, 3)) {
    new Notification('Sluice: unusual domain', { body: `${a.domain} — ${a.suggested_action}`, tag: a.domain });
  }
};
