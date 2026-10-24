import { type JSX, createUniqueId } from 'solid-js';
import { cls } from '../../utils/cls';
import './Popover.css';

type Props = {
  /** Isi tombol pemicu. */
  trigger: JSX.Element;
  /** Nama aksesibel tombol pemicu. */
  label: string;
  children: JSX.Element;
  class?: string;
};

/**
 * Panel interaktif di top layer (tidak terpotong container scroll). Memakai atribut `popover` bawaan
 * browser: Esc dan klik di luar menutup, fokus kembali ke pemicu. Posisi dihitung saat dibuka dan
 * dijepit ke viewport. Untuk teks bantu satu baris pakai data-tooltip, bukan Popover.
 */
export const Popover = (props: Props) => {
  const id = createUniqueId();
  let trigger!: HTMLButtonElement;

  const place = (panel: HTMLElement) => {
    const r = trigger.getBoundingClientRect();
    const w = panel.offsetWidth;
    const h = panel.offsetHeight;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    const below = r.bottom + 4 + h <= window.innerHeight || r.top < h + 12;
    panel.style.left = `${left}px`;
    panel.style.top = `${below ? Math.min(r.bottom + 4, Math.max(8, window.innerHeight - h - 8)) : r.top - h - 4}px`;
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        class={cls('popover__trigger', props.class)}
        aria-label={props.label}
        data-tooltip={props.label}
        popovertarget={id}
      >
        {props.trigger}
      </button>
      <div
        id={id}
        class="popover"
        popover="auto"
        onToggle={(e: Event & { newState?: string }) => e.newState === 'open' && place(e.currentTarget as HTMLElement)}
      >
        {props.children}
      </div>
    </>
  );
};
