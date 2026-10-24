import { Show } from 'solid-js';
import './Banner.css';

/** Penanda data lama: pembaruan terakhir gagal, data terakhir yang valid tetap ditampilkan. */
export const StaleNote = (props: { since: number | null }) => (
  <Show when={props.since}>
    {(t) => (
      <p class="stale-note" role="status">
        Refresh failed. Showing data from {new Date(t()).toLocaleTimeString()}.
      </p>
    )}
  </Show>
);
