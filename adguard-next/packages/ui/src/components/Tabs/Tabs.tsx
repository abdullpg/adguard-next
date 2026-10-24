import { For } from 'solid-js';
import { cls } from '../../utils/cls';
import './Tabs.css';

export type TabItem<T extends string> = { id: T; label: string };

type Props<T extends string> = {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  class?: string;
};

export const Tabs = <T extends string>(props: Props<T>) => (
  <div role="tablist" aria-label={props.label} class={cls('tabs', props.class)}>
    <For each={props.items}>
      {(item) => (
        <button
          type="button"
          role="tab"
          class="tab"
          aria-selected={props.value === item.id ? 'true' : 'false'}
          onClick={() => props.onChange(item.id)}
        >
          {item.label}
        </button>
      )}
    </For>
  </div>
);
