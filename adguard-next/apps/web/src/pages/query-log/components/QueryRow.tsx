import { Show } from 'solid-js';
import { StatusPill } from '@adguard/ui';
import type { QueryRow as Row, QueryStatus } from '../model';
import './QueryRow.css';

const STATUS: Record<QueryStatus, { tone: 'blocked' | 'allowed' | 'on'; label: string; icon: string }> = {
  blocked: { tone: 'blocked', label: 'Blocked', icon: 'block' },
  allowed: { tone: 'allowed', label: 'Allowed', icon: 'check' },
  cached: { tone: 'on', label: 'Cached', icon: 'bolt' },
};

type Props = {
  row: Row;
  selected: boolean;
  /** Plays the entrance animation once: true only for a row just delivered
   * over the live stream, never for one that was already in the list. */
  isNew: boolean;
  onSelect: () => void;
  /** Blokir domain yang lolos, atau izinkan yang diblokir. */
  onQuick?: () => void;
};

/** Satu baris log. Bisa dipilih dengan klik atau Enter untuk membuka detail. */
export const QueryRow = (props: Props) => {
  const status = () => STATUS[props.row.status];

  return (
    <div
      class="query-row"
      classList={{ 'is-selected': props.selected, 'is-entering': props.isNew }}
      role="row"
      tabindex="0"
      aria-selected={props.selected}
      onClick={props.onSelect}
      onKeyDown={(e) => {
        // Tombol di dalam baris menangani tombolnya sendiri.
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          props.onSelect();
        }
      }}
    >
      <span class="query-row__time" data-col="time" role="cell">{props.row.time}</span>
      <span class="query-row__client" data-col="client" role="cell">{props.row.client}</span>
      <span class="query-row__domain" role="cell">{props.row.domain}</span>
      <span class="query-row__type" data-col="type" role="cell">{props.row.type}</span>
      <span class="query-row__answer" data-col="answer" role="cell">{props.row.answer}</span>
      <span class="query-row__status" data-col="status" role="cell">
        <StatusPill tone={status().tone} label={status().label} icon={status().icon} />
        <Show when={props.onQuick}>
          <button
            type="button"
            class="query-row__quick"
            aria-label={`${props.row.status === 'blocked' ? 'Allow' : 'Block'} ${props.row.domain}`}
            onClick={(e) => {
              e.stopPropagation();
              props.onQuick!();
            }}
          >
            {props.row.status === 'blocked' ? 'Allow' : 'Block'}
          </button>
        </Show>
      </span>
    </div>
  );
};
