import { createSignal, onCleanup, onMount } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';

/**
 * Data yang diambil ulang setiap `ms`, disimpan di store dan digabung lewat `reconcile`: setiap
 * pembaruan hanya mengubah nilai yang berbeda, jadi elemen yang ada tidak dibuat ulang dan
 * halaman tidak berkedip. Sengaja BUKAN createResource: resource yang di-refetch di bawah
 * Suspense memunculkan fallback dan mengganti seluruh halaman setiap putaran.
 *
 * Pengambilan dilewati saat tab tidak terlihat atau saat `opts.idle()` true (data sedang didorong lewat stream). Bila pengambilan ulang gagal setelah ada data,
 * data valid terakhir dipertahankan dan `staleSince` berisi waktunya. Kegagalan pemuatan awal
 * tersedia lewat `data.error` (tidak dilempar).
 */
export const createPolledResource = <T>(fetcher: () => Promise<T>, ms: number, opts?: { idle?: () => boolean }) => {
  const [state, setState] = createStore<{ value?: T }>({});
  const [error, setError] = createSignal<unknown>();
  const [loading, setLoading] = createSignal(true);
  const [staleSince, setStaleSince] = createSignal<number | null>(null);
  let lastGood: number | undefined;
  let seq = 0;

  const put = (v: T | undefined) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setState('value', (typeof v === 'object' && v !== null ? reconcile(v as any) : v) as any);

  const refetch = async () => {
    const id = ++seq;
    try {
      const v = await fetcher();
      if (id !== seq) return; // jawaban lebih baru sudah tiba
      put(v);
      lastGood = Date.now();
      setStaleSince(null);
      setError(undefined);
    } catch (e) {
      if (id !== seq) return;
      if (lastGood === undefined) setError(e);
      else setStaleSince(lastGood);
    } finally {
      if (id === seq) setLoading(false);
    }
  };

  const data = (() => state.value) as (() => T | undefined) & { readonly error: unknown; readonly loading: boolean };
  Object.defineProperties(data, { error: { get: error }, loading: { get: loading } });

  void refetch();

  onMount(() => {
    const tick = () => {
      if (document.visibilityState === 'visible' && !opts?.idle?.()) void refetch();
    };
    const timer = setInterval(tick, ms);
    document.addEventListener('visibilitychange', tick);
    onCleanup(() => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    });
  });

  return [data, { refetch, mutate: put, staleSince }] as const;
};
