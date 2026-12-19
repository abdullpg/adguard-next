import { type JSX, Show } from 'solid-js';
import './TopAppBar.css';

type Props = {
  title: string;
  /** Satu kalimat yang menjelaskan fungsi halaman. */
  subtitle?: string;
  /** Aksi di kanan, misalnya status chip atau avatar. */
  actions?: JSX.Element;
};

export const TopAppBar = (props: Props) => (
  <header class="top-bar">
    <div class="top-bar__heading">
      <h1 class="top-bar__title">{props.title}</h1>
      <Show when={props.subtitle}>
        <p class="top-bar__subtitle">{props.subtitle}</p>
      </Show>
    </div>
    <Show when={props.actions}>
      <div class="top-bar__actions">{props.actions}</div>
    </Show>
  </header>
);
