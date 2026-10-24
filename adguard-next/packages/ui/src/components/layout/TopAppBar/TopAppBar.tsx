import { type JSX, For, Show } from 'solid-js';
import './TopAppBar.css';

type Props = {
  title: string;
  /** Jejak di atas judul, misalnya ["Observability", "Query log"]. Item terakhir = halaman ini. */
  crumbs?: string[];
  /** Satu kalimat yang menjelaskan fungsi halaman. */
  subtitle?: string;
  /** Aksi di kanan, misalnya status chip atau avatar. */
  actions?: JSX.Element;
};

export const TopAppBar = (props: Props) => (
  <header class="top-bar">
    <div class="top-bar__heading">
      <Show when={props.crumbs && props.crumbs.length > 1}>
        <nav class="top-bar__crumbs" aria-label="Breadcrumb">
          <ol>
            <For each={props.crumbs}>
              {(c, i) => (
                <li aria-current={i() === props.crumbs!.length - 1 ? 'page' : undefined}>{c}</li>
              )}
            </For>
          </ol>
        </nav>
      </Show>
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
