import { type JSX, Show } from 'solid-js';
import { cls } from '../../utils/cls';
import './Card.css';

type Props = {
  title?: string;
  /** Aksi di sisi kanan header, misalnya tombol teks. */
  action?: JSX.Element;
  class?: string;
  /** Penjelasan singkat sebagai tooltip (hover dan fokus keyboard). */
  hint?: string;
  children: JSX.Element;
};

export const Card = (props: Props) => (
  <section class={cls('card', props.class)} data-tooltip={props.hint} tabindex={props.hint ? 0 : undefined}>
    <Show when={props.title || props.action}>
      <header class="card__header">
        <h2 class="card__title">{props.title}</h2>
        {props.action}
      </header>
    </Show>
    {props.children}
  </section>
);
