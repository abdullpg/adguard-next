import { type JSX, Show, splitProps } from 'solid-js';
import { cls } from '../../utils/cls';
import { Icon } from '../Icon/Icon';
import './TextField.css';

type Props = JSX.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  leadingIcon?: string;
  /** Elemen kanan, misalnya IconButton show/hide password. */
  trailing?: JSX.Element;
  error?: string;
};

export const TextField = (props: Props) => {
  const [local, input] = splitProps(props, ['label', 'leadingIcon', 'trailing', 'error', 'class']);

  return (
    <div class="tf-group">
      <label class="tf-label" for={input.id}>
        {local.label}
      </label>
      <div
        class={cls(
          'tf',
          !!local.leadingIcon && 'has-leading',
          !!local.trailing && 'has-trailing',
          !!local.error && 'is-error',
          local.class,
        )}
      >
        <Show when={local.leadingIcon}>
          <Icon name={local.leadingIcon!} class="tf__lead" />
        </Show>
        <input {...input} class="tf__input" aria-invalid={local.error ? 'true' : undefined} />
        <Show when={local.error}>
          <Icon name="error" class="tf__error" />
        </Show>
        <Show when={local.trailing}>
          <div class="tf__trailing">{local.trailing}</div>
        </Show>
      </div>
      <div class="tf__support" role="alert" aria-live="polite">
        {local.error ?? ''}
      </div>
    </div>
  );
};
