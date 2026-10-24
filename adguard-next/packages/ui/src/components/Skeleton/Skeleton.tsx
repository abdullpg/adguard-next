import { For } from 'solid-js';
import './Skeleton.css';

type Props = {
  /** Nama konten yang dimuat, dibacakan pembaca layar. */
  label: string;
  /** Jumlah baris placeholder. */
  lines?: number;
};

/** Placeholder bentuk-konten untuk pemuatan awal. Animasi mati otomatis saat reduced-motion. */
export const Skeleton = (props: Props) => (
  <div class="skeleton" role="status" aria-label={`Loading ${props.label}`}>
    <For each={Array.from({ length: props.lines ?? 3 })}>{(_, i) => <span class="skeleton__line" style={{ width: `${100 - (i() % 3) * 15}%` }} />}</For>
  </div>
);
