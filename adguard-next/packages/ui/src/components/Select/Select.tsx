import { For, type JSX, splitProps } from 'solid-js';
import './Select.css';

type Option = { value: string; label: string };

type Props = Omit<JSX.SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> & {
  label: string;
  options: Option[];
  onChange: (value: string) => void;
};

export const Select = (props: Props) => {
  const [local, rest] = splitProps(props, ['label', 'options', 'onChange', 'value']);
  return (
    <div class="tf-group">
      <label class="tf-label" for={rest.id}>
        {local.label}
      </label>
      <select {...rest} class="select" value={local.value} onChange={(e) => local.onChange(e.currentTarget.value)}>
        <For each={local.options}>{(o) => <option value={o.value} selected={o.value === local.value}>{o.label}</option>}</For>
      </select>
    </div>
  );
};
