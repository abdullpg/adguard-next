import { type JSX, Show } from 'solid-js';
import { cls } from '../../utils/cls';
import './Card.css';

type Props = {
  title?: string;
  /** Aksi di sisi kanan header, misalnya tombol teks. */
  action?: JSX.Element;
  class?: string;
  /** Penjelasan singkat, tampil di bawah judul. */
  hint?: string;
  children: JSX.Element;
};

export const Card = (props: Props) => (
  <section class={cls('card', props.class)}>
    <Show when={props.title || props.action}>
      <header class="card__header">
        <h2 class="card__title">{props.title}</h2>
        {props.action}
      </header>
    </Show>
    <Show when={props.hint}>
      <p class="card__sub">{props.hint}</p>
    </Show>
    {props.children}
  </section>
);
