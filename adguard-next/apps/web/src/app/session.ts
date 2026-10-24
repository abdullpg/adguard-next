import { createSignal } from 'solid-js';
import { api, ApiError } from '@adguard/api-client';

/** null = belum dicek. Nilai diisi dari backend saat bootstrap. */
const [installed, setInstalled] = createSignal<boolean | null>(null);
const [signedIn, setSignedIn] = createSignal(false);

/**
 * Tentukan tahap awal dari /control/status:
 * 200 = sudah install dan sudah login (cookie valid),
 * 401/403 = sudah install tapi belum login,
 * lainnya = belum install.
 */
const bootstrap = async () => {
  // Setup belum selesai jika endpoint install masih tersedia. Cek ini dulu,
  // karena server menjawab 403 di /control/status saat belum ada user.
  try {
    await api.installAddresses();
    setInstalled(false);
    setSignedIn(false);

    return;
  } catch {
    // Sudah terinstal: lanjut ke cek status.
  }

  try {
    await api.status();
    setInstalled(true);
    setSignedIn(true);
  } catch (err) {
    const authRequired = err instanceof ApiError && (err.status === 401 || err.status === 403);
    setInstalled(authRequired ? true : false);
    setSignedIn(false);
  }
};

export const session = { installed, setInstalled, signedIn, setSignedIn, bootstrap };
