import { type JSX, Show, splitProps } from 'solid-js';
import { cls } from '../../utils/cls';
import { Icon } from '../Icon/Icon';
import './Chip.css';

type Props = Omit<JSX.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  selected: boolean;
  children: JSX.Element;
};

/** Filter chip Material 3: tanda centang muncul saat terpilih. */
export const Chip = (props: Props) => {
  const [local, rest] = splitProps(props, ['selected', 'children', 'class']);

  return (
    <button
      {...rest}
      type="button"
      aria-pressed={local.selected ? 'true' : 'false'}
      class={cls('chip', local.class)}
    >
      <Show when={local.selected}>
        <Icon name="check" size={18} />
      </Show>
      {local.children}
    </button>
  );
};
