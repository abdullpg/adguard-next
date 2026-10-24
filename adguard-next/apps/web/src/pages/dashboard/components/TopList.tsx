import { Index, Show } from 'solid-js';
import { Button, Card, Icon, ProgressBar } from '@adguard/ui';
import { openTopDetail } from '../../../app/topDetail';
import './TopList.css';

type Row = { label: string; value: number };

/** Jumlah baris yang tampil di dashboard. Sisanya ada di halaman lengkap. */
export const PREVIEW_ROWS = 10;

type Props = {
  title: string;
  rows: Row[];
  /** Domain memakai font monospace. */
  mono?: boolean;
  tone?: 'primary' | 'error';
  /** Ikon kecil di tombol "Lihat semua", agar setiap daftar mudah dikenali. */
  icon?: string;
  /** Penjelasan di tooltip kartu. */
  hint?: string;
};

/** Peringkat 10 teratas dengan bar proporsional. Tombol di bawah membuka daftar lengkap. */
export const TopList = (props: Props) => {
  const preview = () => props.rows.slice(0, PREVIEW_ROWS);
  const max = () => Math.max(1, ...preview().map((r) => r.value));

  return (
    <Card title={props.title} hint={props.hint}>
      <Show when={props.rows.length > 0} fallback={<p class="chart__empty">No data yet.</p>}>
        <ul class="top-list">
          <Index each={preview()}>
            {(row, i) => (
              <li class="top-list__item" style={{ '--i': i }}>
                <div class="top-list__head">
                  <span class={props.mono ? 'top-list__label top-list__label--mono' : 'top-list__label'}>{row().label}</span>
                  <span class="top-list__value">{row().value.toLocaleString()}</span>
                </div>
                <ProgressBar value={row().value / max()} tone={props.tone} label={`${row().label}: ${row().value}`} />
              </li>
            )}
          </Index>
        </ul>
        <Show when={props.rows.length > PREVIEW_ROWS}>
          <div class="top-list__more">
            <Button
              variant="text"
              onClick={() =>
                openTopDetail({ title: props.title, rows: props.rows, mono: props.mono, tone: props.tone })
              }
            >
              <Icon name={props.icon ?? 'open_in_new'} size={18} />
              See all {props.rows.length.toLocaleString()}
            </Button>
          </div>
        </Show>
      </Show>
    </Card>
  );
};
