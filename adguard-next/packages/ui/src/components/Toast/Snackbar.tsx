import { Show, createEffect, createSignal, onCleanup } from 'solid-js';
import './Toast.css';

/**
 * Snackbar Material 3: hasil sebuah aksi, di bawah tengah, hilang sendiri. Memakai popover supaya
 * tetap terlihat di atas dialog. Untuk masalah yang menetap pakai Banner.
 */
export const Snackbar = (props: { message: string }) => {
  const [open, setOpen] = createSignal(true);

  createEffect(() => {
    void props.message;
    setOpen(true);
    const timer = setTimeout(() => setOpen(false), 6000);
    onCleanup(() => clearTimeout(timer));
  });

  return (
    <Show when={open()}>
      <div class="toast toast--snackbar" role="status" popover="manual" ref={(el) => queueMicrotask(() => el.isConnected && el.showPopover?.())}>
        {props.message}
      </div>
    </Show>
  );
};
