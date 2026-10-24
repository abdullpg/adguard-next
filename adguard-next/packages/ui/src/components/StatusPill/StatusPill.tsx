import { cls } from '../../utils/cls';
import { Icon } from '../Icon/Icon';
import './StatusPill.css';

export type PillTone = 'on' | 'off' | 'warning' | 'blocked' | 'allowed';

type Props = {
  tone: PillTone;
  label: string;
  icon?: string;
};

/** Status selalu teks + ikon, tidak hanya warna. */
export const StatusPill = (props: Props) => (
  <span class={cls('pill', `pill--${props.tone}`)}>
    {props.icon && <Icon name={props.icon} size={18} />}
    {props.label}
  </span>
);
