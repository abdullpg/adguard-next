import { createEffect, createSignal, on, onCleanup } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';

export type Tick = {
  t: number;
  protection_enabled: boolean;
  protection_disabled_ms: number;
  totals?: { queries: number; blocked: number; avg_processing_time: number };
  rev: { traffic: number; activity: number };
};

export const parseTick = (raw: string): Tick | null => {
  try {
    const v = JSON.parse(raw) as Tick;
    return typeof v?.t === 'number' && v.rev ? v : null;
  } catch {
    return null;
  }
};

const [tick, setTick] = createStore<{ value?: Tick }>({});
const [live, setLive] = createSignal(false);
let source: EventSource | null = null;
let users = 0;

const open = () => {
  source = new EventSource('/control/stream');
  source.addEventListener('tick', (e) => {
    const v = parseTick((e as MessageEvent<string>).data);
    if (!v) return;
    setTick('value', reconcile(v));
    setLive(true);
  });
  source.onerror = () => setLive(false);
};

/**
 * Satu koneksi SSE bersama untuk semua halaman. Dibuka saat ada yang memakai, ditutup saat tidak
 * ada lagi. `live` salah bila koneksi putus; pemanggil harus kembali ke data polling.
 */
export const useStream = () => {
  if (users++ === 0) open();
  onCleanup(() => {
    if (--users === 0) {
      source?.close();
      source = null;
      setLive(false);
    }
  });

  return { tick: () => tick.value, live };
};

/**
 * Ambil ulang data halaman saat nilai `pick(tick)` berubah. Dipakai bersama `idle: live` pada
 * `createPolledResource`: polling berhenti selama stream tersambung dan lanjut sendiri bila putus.
 */
export const onStreamChange = (pick: (t: Tick) => unknown, refetch: () => unknown) => {
  const { tick, live } = useStream();
  createEffect(
    on(
      () => (live() && tick() ? pick(tick()!) : undefined),
      (v, prev) => {
        if (v !== undefined && prev !== undefined && v !== prev) void refetch();
      },
      { defer: true },
    ),
  );

};
