import { For, Show, createUniqueId } from 'solid-js';
import { cls } from '../../utils/cls';
import '../Checkbox/Checkbox.css';
import './RadioGroup.css';

export type RadioOption<T extends string> = { id: T; label: string; helper?: string; disabled?: boolean };

type Props<T extends string> = {
  /** Judul grup (legend), wajib agar pembaca layar tahu pertanyaannya. */
  legend: string;
  options: RadioOption<T>[];
  value: T;
  onChange: (next: T) => void;
  class?: string;
};

/** Satu pilihan dari beberapa; panah keyboard berpindah antaropsi (perilaku radio bawaan browser). */
export const RadioGroup = <T extends string>(props: Props<T>) => {
  const name = createUniqueId();

  return (
    <fieldset class={cls('radio-group', props.class)}>
      <legend class="radio-group__legend">{props.legend}</legend>
      <For each={props.options}>
        {(o) => (
          <label class="radio">
            <input
              type="radio"
              name={name}
              checked={props.value === o.id}
              disabled={o.disabled}
              onChange={() => props.onChange(o.id)}
            />
            <span class="checkbox__text">
              {o.label}
              <Show when={o.helper}>
                <small class="checkbox__helper">{o.helper}</small>
              </Show>
            </span>
          </label>
        )}
      </For>
    </fieldset>
  );
};
