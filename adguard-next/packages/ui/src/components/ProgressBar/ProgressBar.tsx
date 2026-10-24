import { cls } from '../../utils/cls';
import './ProgressBar.css';

type Props = {
  /** Nilai 0 sampai 1. */
  value: number;
  tone?: 'primary' | 'error';
  label: string;
};

export const ProgressBar = (props: Props) => {
  const percent = () => Math.min(100, Math.max(0, props.value * 100));

  return (
    <div class="progress" role="progressbar" aria-label={props.label} aria-valuenow={percent()} aria-valuemin={0} aria-valuemax={100}>
      <div
        class={cls('progress__bar', props.tone === 'error' && 'progress__bar--error')}
        style={{ width: `${percent()}%` }}
      />
    </div>
  );
};
