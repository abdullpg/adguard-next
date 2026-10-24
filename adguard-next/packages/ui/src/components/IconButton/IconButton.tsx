import { type JSX, splitProps } from 'solid-js';
import { cls } from '../../utils/cls';
import { Icon } from '../Icon/Icon';
import './IconButton.css';

type Props = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  icon: string;
  /** Wajib: ikon saja tidak punya teks, jadi label aksesibilitas harus ada. */
  label: string;
  pressed?: boolean;
};

export const IconButton = (props: Props) => {
  const [local, rest] = splitProps(props, ['icon', 'label', 'pressed', 'class']);

  return (
    <button
      {...rest}
      type={props.type ?? 'button'}
      aria-label={local.label}
      aria-pressed={local.pressed === undefined ? undefined : local.pressed ? 'true' : 'false'}
      class={cls('icon-btn', local.class)}
      data-tooltip={local.label}
    >
      <Icon name={local.icon} size={20} />
    </button>
  );
};
