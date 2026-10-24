import { type JSX, Show, createUniqueId, splitProps } from 'solid-js';
import { cls } from '../../utils/cls';
import './Checkbox.css';

type Props = Omit<JSX.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'type'> & {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Label terlihat. */
  label: string;
  /** Teks bantu di bawah label, terhubung lewat aria-describedby. */
  helper?: string;
};

/** Pilihan ya/tidak yang baru berlaku setelah disimpan (untuk yang langsung berlaku, pakai Switch). */
export const Checkbox = (props: Props) => {
  const [local, rest] = splitProps(props, ['checked', 'onChange', 'label', 'helper', 'class']);
  const help = createUniqueId();

  return (
    <label class={cls('checkbox', local.class)}>
      <input
        {...rest}
        type="checkbox"
        checked={local.checked}
        aria-describedby={local.helper ? help : undefined}
        onChange={(e) => local.onChange(e.currentTarget.checked)}
      />
      <span class="checkbox__text">
        {local.label}
        <Show when={local.helper}>
          <small id={help} class="checkbox__helper">{local.helper}</small>
        </Show>
      </span>
    </label>
  );
};
