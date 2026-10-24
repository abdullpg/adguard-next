import { cls } from '../../utils/cls';

type Props = {
  name: string;
  size?: 18 | 20 | 24;
  class?: string;
};

/** Ikon Material Symbols Rounded. Dekoratif, teks aksesibel ada di elemen induk. */
export const Icon = (props: Props) => (
  <span
    class={cls('material-symbols-rounded', props.class)}
    style={{ 'font-size': `${props.size ?? 20}px` }}
    aria-hidden="true"
  >
    {props.name}
  </span>
);
