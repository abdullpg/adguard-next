import { type JSX, Show, splitProps } from 'solid-js';
import { cls } from '../../utils/cls';
import { Icon } from '../Icon/Icon';
import './Button.css';

export type ButtonVariant = 'filled' | 'tonal' | 'outlined' | 'text' | 'danger';

type Props = JSX.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  icon?: string;
  loading?: boolean;
};

export const Button = (props: Props) => {
  const [local, rest] = splitProps(props, ['variant', 'icon', 'loading', 'class', 'children']);

  return (
    <button
      {...rest}
      type={props.type ?? 'button'}
      disabled={props.disabled || local.loading}
      aria-busy={local.loading ? 'true' : undefined}
      class={cls(
        'btn',
        `btn--${local.variant ?? 'filled'}`,
        local.loading && 'is-loading',
        local.class,
      )}
    >
      <Show when={local.icon}>
        <Icon name={local.icon!} size={18} />
      </Show>
      <span class="btn__label">{local.children}</span>
    </button>
  );
};
