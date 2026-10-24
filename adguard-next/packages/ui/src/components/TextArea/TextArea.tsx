import { type JSX, splitProps } from 'solid-js';
import './TextArea.css';

type Props = JSX.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string };

/** Area teks monospace untuk daftar (upstream, aturan). Label tetap terlihat. */
export const TextArea = (props: Props) => {
  const [local, rest] = splitProps(props, ['label']);
  return (
    <div class="tf-group">
      <label class="tf-label" for={rest.id}>
        {local.label}
      </label>
      <textarea {...rest} class="textarea" spellcheck={false} />
    </div>
  );
};
