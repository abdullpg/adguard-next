import { type JSX, splitProps } from 'solid-js';
import { cls } from '../../utils/cls';
import './Switch.css';

type Props = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> & {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Label aksesibilitas, karena switch tidak punya teks sendiri. */
  label: string;
};

export const Switch = (props: Props) => {
  const [local, rest] = splitProps(props, ['checked', 'onChange', 'label', 'class']);

  return (
    <button
      {...rest}
      type="button"
      role="switch"
      aria-checked={local.checked ? 'true' : 'false'}
      aria-label={local.label}
      class={cls('switch', local.class)}
      onClick={() => local.onChange(!local.checked)}
    />
  );
};
