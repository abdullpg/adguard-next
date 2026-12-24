import { describeSeries } from '../../../app/chartSummary';
import { For, Show, createMemo, createSignal } from 'solid-js';
import { Card } from '@adguard/ui';
import { bucketWindow, type TimeWindow } from '../../../app/timeWindow';
import './QueriesChart.css';

const W = 600;
const H = 180;
const PAD = 6;

/** Skala sumbu Y yang rapi: 0..n dengan 4 garis bantu. */
export const niceMax = (v: number) => {
  if (v <= 4) return 4;
  const mag = 10 ** Math.floor(Math.log10(v));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s * 4 >= v)!;
  return step * 4;
};

const xAt = (i: number, n: number) => (i * W) / Math.max(1, n - 1);
const yAt = (v: number, max: number) => H - PAD - (v / max) * (H - PAD * 2);

/** Kurva halus (monotone-ish) lewat titik tengah; cukup untuk 24-30 titik tanpa overshoot besar. */
const line = (values: number[], max: number) => {
  const pts = values.map((v, i) => [xAt(i, values.length), yAt(v, max)] as const);
  return pts
    .map(([x, y], i) => {
      if (i === 0) return `M${x.toFixed(1)},${y.toFixed(1)}`;
      const [px, py] = pts[i - 1];
      const cx = (px + x) / 2;
      return `C${cx.toFixed(1)},${py.toFixed(1)} ${cx.toFixed(1)},${y.toFixed(1)} ${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
};

export const pointLabel = (i: number, n: number, unit: 'hours' | 'days') => {
  const ago = n - 1 - i;
  if (ago === 0) return unit === 'hours' ? 'This hour' : 'Today';
  return unit === 'hours' ? `${ago}h ago` : `${ago}d ago`;
};

type Props = {
  total: number[];
  blocked: number[];
  title?: string;
  /** Nama satu-satunya seri; `blocked` diabaikan dan `total` memakai warna blokir. */
  single?: string;
  unit: 'hours' | 'days';
  average: string;
  /** Waktu data terakhir diterima (ms), untuk penanda kesegaran. */
  updatedAt?: number;
  /** Klik atau Enter pada satu titik membuka query pada jam/hari itu. */
  onDrill?: (w: TimeWindow) => void;
};

/** Dua kurva berskala sama, grid, sumbu Y, dan tooltip yang mengikuti kursor/keyboard. */
export const QueriesChart = (props: Props) => {
  const [hover, setHover] = createSignal<number | null>(null);
  const n = () => props.total.length;
  const max = createMemo(() => niceMax(Math.max(1, ...props.total)));
  const totalAll = () => props.total.reduce((a, b) => a + b, 0);
  const blockedAll = () => props.blocked.reduce((a, b) => a + b, 0);
  const ticks = () => [0, 1, 2, 3, 4].map((k) => (max() * k) / 4);

  const move = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    setHover(Math.round(ratio * (n() - 1)));
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n()) - 1));
    else if (e.key === 'ArrowRight') setHover((h) => Math.min(n() - 1, (h ?? -1) + 1));
    else if (e.key === 'Enter' && hover() !== null && props.onDrill) props.onDrill(bucketWindow(hover()!, n(), props.unit));
    else if (e.key === 'Escape') setHover(null);
    else return;
    e.preventDefault();
  };

  const h = () => hover();
  const fresh = () => (props.updatedAt ? new Date(props.updatedAt).toLocaleTimeString() : '');

  return (
    <div class="chart-card" classList={{ 'chart--single': !!props.single }}>
    <Card
      title={props.title ?? `Queries over ${n()} ${props.unit}`}
      action={
        <span class="chart__avg" title="Refreshes every 5 seconds">
          {props.average}
          <Show when={fresh()}> · updated {fresh()}</Show>
        </span>
      }
    >
      <Show when={n() > 1 && totalAll() > 0} fallback={<p class="chart__empty">Nothing recorded in this period yet.</p>}>
        <div class="chart__legend">
          <span class="chart__key is-total" /> {props.single ?? 'All queries'} ({totalAll().toLocaleString()})
          <Show when={!props.single}>
            <span class="chart__key is-blocked" /> Blocked ({blockedAll().toLocaleString()})
          </Show>
        </div>
        <div class="chart-wrap">
          <div class="chart__yaxis" aria-hidden="true">
            <For each={[...ticks()].reverse()}>{(t) => <span>{Math.round(t).toLocaleString()}</span>}</For>
          </div>
          <div
            class="chart__plot"
            tabindex="0"
            role="img"
            aria-label={`Queries and blocked queries per ${props.unit === 'hours' ? 'hour' : 'day'}. Use left and right arrow keys to read each point, Enter to open them in the query log. ${describeSeries('All queries', props.total)} ${describeSeries('Blocked', props.blocked)}`}
            onPointerMove={move}
            onPointerLeave={() => setHover(null)}
            onKeyDown={key}
            onClick={() => hover() !== null && props.onDrill?.(bucketWindow(hover()!, n(), props.unit))}
            classList={{ 'is-drill': !!props.onDrill }}
            onBlur={() => setHover(null)}
          >
            <svg class="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
              <For each={ticks()}>
                {(t) => <line class="chart__grid" x1="0" x2={W} y1={yAt(t, max())} y2={yAt(t, max())} vector-effect="non-scaling-stroke" />}
              </For>
              <path class="chart__area is-total" d={`${line(props.total, max())} L${W},${H - PAD} L0,${H - PAD} Z`} />
              <path class="chart__line is-total" d={line(props.total, max())} vector-effect="non-scaling-stroke" />
              <path class="chart__line is-blocked" d={line(props.blocked, max())} vector-effect="non-scaling-stroke" />
              <Show when={h() !== null}>
                <line class="chart__cursor" x1={xAt(h()!, n())} x2={xAt(h()!, n())} y1="0" y2={H} vector-effect="non-scaling-stroke" />
              </Show>
            </svg>
            <Show when={h() !== null}>
              <span class="chart__dot is-total" style={{ left: `${(h()! / (n() - 1)) * 100}%`, top: `${(yAt(props.total[h()!], max()) / H) * 100}%` }} />
              <span class="chart__dot is-blocked" style={{ left: `${(h()! / (n() - 1)) * 100}%`, top: `${(yAt(props.blocked[h()!] ?? 0, max()) / H) * 100}%` }} />
              <div class="chart__tip" classList={{ 'is-right': h()! < n() / 2 }} style={{ left: `${(h()! / (n() - 1)) * 100}%` }} role="status">
                <strong>{pointLabel(h()!, n(), props.unit)}</strong>
                <span><i class="chart__key is-total" /> {props.total[h()!].toLocaleString()} {props.single ? 'blocked' : 'queries'}</span>
                <Show when={!props.single}>
                  <span><i class="chart__key is-blocked" /> {(props.blocked[h()!] ?? 0).toLocaleString()} blocked
                    <Show when={props.total[h()!] > 0}> ({Math.round(((props.blocked[h()!] ?? 0) / props.total[h()!]) * 100)}%)</Show>
                  </span>
                </Show>
                <Show when={props.onDrill}>
                  <em class="chart__drill">Click to open these queries</em>
                </Show>
              </div>
            </Show>
          </div>
        </div>
      </Show>
    </Card>
    </div>
  );
};
