import { type Component, Show, createSignal } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { Banner, Skeleton } from '@adguard/ui';

/**
 * Halaman yang dimuat saat dibutuhkan. Sengaja tanpa Suspense: resource di dalam halaman yang
 * di-refetch akan memicu fallback Suspense dan mengganti seluruh halaman dengan skeleton.
 * Skeleton di sini hanya tampil selama berkas halaman diunduh.
 */
export const lazyPage = (load: () => Promise<Component>, label = 'page'): Component => () => {
  const [page, setPage] = createSignal<Component>();
  const [failed, setFailed] = createSignal(false);

  const run = () => {
    setFailed(false);
    load().then((c) => setPage(() => c), () => setFailed(true));
  };
  run();

  return (
    <Show when={!failed()} fallback={<Banner message={`Could not load the ${label}.`} action={{ label: 'Retry', onClick: run }} />}>
      <Show when={page()} fallback={<Skeleton label={label} lines={5} />}>
        {(c) => <Dynamic component={c()} />}
      </Show>
    </Show>
  );
};
