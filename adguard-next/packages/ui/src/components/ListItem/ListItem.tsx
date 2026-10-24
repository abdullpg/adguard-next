import { type JSX, Show } from 'solid-js';
import './ListItem.css';

type Props = {
  headline: JSX.Element;
  supporting?: JSX.Element;
  leading?: JSX.Element;
  trailing?: JSX.Element;
  /** Penjelasan singkat sebagai tooltip. */
  hint?: string;
};

export const ListItem = (props: Props) => (
  <div class="list-item" data-tooltip={props.hint} tabindex={props.hint ? 0 : undefined}>
    <Show when={props.leading}>{props.leading}</Show>
    <div class="list-item__body">
      <span class="list-item__headline">{props.headline}</span>
      <Show when={props.supporting}>
        <span class="list-item__supporting">{props.supporting}</span>
      </Show>
    </div>
    <Show when={props.trailing}>
      <div class="list-item__trailing">{props.trailing}</div>
    </Show>
  </div>
);
