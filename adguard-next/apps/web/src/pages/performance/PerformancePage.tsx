import { describeSeries } from '../../app/chartSummary';
import { For, Index, Show, createMemo, createSignal } from 'solid-js';
import { Banner, Card, Chip, ListItem, Skeleton, StaleNote } from '@adguard/ui';
import { api, type Performance } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';
import { onStreamChange, useStream } from '../../app/stream';
import { detectSignals } from '../../app/signals';
import { StatCards, type StatItem } from '../dashboard/components/StatCards';
import './performance.css';

const WINDOWS = [
  { seconds: 900, label: '15 minutes' },
  { seconds: 3600, label: '1 hour' },
  { seconds: 86400, label: '24 hours' },
];

const ms = (n: number) => (n >= 100 ? `${Math.round(n)} ms` : `${n.toFixed(1)} ms`);
const ERROR_CODES = ['SERVFAIL', 'REFUSED', 'FORMERR', 'NOTIMP', 'NONE', 'OTHER'];

/** Timeline: batang = jumlah query per irisan waktu, garis = p95 latensi. Lonjakan terlihat, tidak dirata-rata. */
const Timeline = (props: { data: Performance }) => {
  const [hover, setHover] = createSignal<number | null>(null);
  const W = 600;
  const H = 140;
  const n = () => props.data.timeline.length;
  const maxCount = () => Math.max(1, ...props.data.timeline.map((b) => b.count));
  const maxP95 = () => Math.max(1, ...props.data.timeline.map((b) => b.p95));
  const bw = () => W / n();
  const line = () =>
    props.data.timeline
      .map((b, i) => `${(i * bw() + bw() / 2).toFixed(1)},${(H - (b.p95 / maxP95()) * (H - 10) - 2).toFixed(1)}`)
      .join(' ');

  const move = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setHover(Math.min(n() - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * n()))));
  };
  const b = () => (hover() === null ? null : props.data.timeline[hover()!]);

  return (
    <div class="perf-plot" onPointerMove={move} onPointerLeave={() => setHover(null)} tabindex="0" role="img"
      aria-label={`Queries and 95th percentile latency over time. Use arrow keys to read each slice. ${describeSeries('Queries', props.data.timeline.map((b) => b.count))} ${describeSeries('p95 latency', props.data.timeline.map((b) => b.p95), ' ms')}`}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n()) - 1));
        else if (e.key === 'ArrowRight') setHover((h) => Math.min(n() - 1, (h ?? -1) + 1));
        else if (e.key === 'Escape') setHover(null);
        else return;
        e.preventDefault();
      }}
      onBlur={() => setHover(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        <For each={props.data.timeline}>
          {(t, i) => (
            <rect class="perf-bar" classList={{ 'has-error': t.errors > 0, 'is-hover': hover() === i() }} x={i() * bw() + 1} width={Math.max(1, bw() - 2)}
              y={H - (t.count / maxCount()) * (H - 10)} height={(t.count / maxCount()) * (H - 10)} />
          )}
        </For>
        <polyline class="perf-line" points={line()} vector-effect="non-scaling-stroke" />
      </svg>
      <Show when={b()}>
        {(t) => (
          <div class="perf-tip" classList={{ 'is-right': hover()! < n() / 2 }} style={{ left: `${((hover()! + 0.5) / n()) * 100}%` }} role="status">
            <strong>{new Date(t().at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>
            <span>{t().count.toLocaleString()} queries</span>
            <span>p95 {ms(t().p95)}</span>
            <span>{t().errors} failed</span>
          </div>
        )}
      </Show>
    </div>
  );
};

/** DNS performance: persentil latensi, cache, status respons, laju query, dan proses. Sinyal anomali dibandingkan dengan baseline 24 jam. */
export const PerformancePage = () => {
  const [seconds, setSeconds] = createSignal(WINDOWS[0].seconds);
  const { live } = useStream();
  const [perf, { refetch, staleSince }] = createPolledResource(() => api.performance(seconds()), 5000, { idle: live });
  onStreamChange((t) => t.rev.activity, refetch);
  const [baseline] = createPolledResource(() => api.performance(86400), 60000);

  const items = createMemo<StatItem[]>(() => {
    const p = perf();
    if (!p) return [];
    const errs = ERROR_CODES.reduce((a, c) => a + (p.status[c] ?? 0), 0);

    return [
      { label: 'Queries per second', value: p.qps_avg.toFixed(2), icon: 'speed', hint: `Average over the window. Busiest 10 seconds: ${p.qps_peak.toFixed(1)} queries/s.` },
      { label: 'p50 latency', value: ms(p.resolved.p50), icon: 'timer', hint: 'Half of resolved lookups were faster than this. Blocked queries are excluded.' },
      { label: 'p95 latency', value: ms(p.resolved.p95), icon: 'timer', hint: '95% of resolved lookups were faster than this. The slowest 5% are slower.' },
      { label: 'p99 latency', value: ms(p.resolved.p99), icon: 'timer', hint: `99% were faster than this. The slowest single lookup was ${ms(p.resolved.max)}.` },
      {
        label: 'Cache hit ratio',
        value: p.cache.ratio < 0 ? 'No data' : `${Math.round(p.cache.ratio * 100)}%`,
        icon: 'bolt',
        hint: p.cache.known === 0 ? 'Cache state is recorded only for queries after this feature was added.' : `${p.cache.hits.toLocaleString()} of ${p.cache.known.toLocaleString()} answered queries came from the cache.`,
      },
      { label: 'Failed responses', value: errs.toLocaleString(), icon: 'error', tone: errs > 0 ? 'error' : undefined, hint: 'SERVFAIL, REFUSED, malformed, or no response recorded. NXDOMAIN is a normal answer and is not counted here.' },
    ];
  });

  const signals = createMemo(() => {
    const p = perf();
    const b = baseline();

    return p && b && seconds() < 86400 ? detectSignals(p, b) : [];
  });

  const statuses = () => Object.entries(perf()?.status ?? {}).sort((a, b) => b[1] - a[1]);

  return (
    <div class="perf">
      <div class="perf__windows">
        <For each={WINDOWS}>{(w) => <Chip selected={seconds() === w.seconds} onClick={() => setSeconds(w.seconds)}>{w.label}</Chip>}</For>
      </div>

      <StaleNote since={staleSince()} />
      <Show when={perf()} fallback={<Skeleton label="performance data" lines={4} />}>
        {(p) => (
          <>
            <Show when={p().queries === 0}>
              <Banner message="No queries were recorded in this window yet." />
            </Show>

            <StatCards items={items()} />

            <Show when={signals().length > 0 || seconds() === 86400}>
              <Card title="Unusual patterns" hint="Compared with the average of the last 24 hours. These are signals to look into, not confirmed problems or threats.">
                <Show when={seconds() < 86400} fallback={<p class="perf__muted">Pick a shorter window to compare it with the 24 hour baseline.</p>}>
                  <For each={signals()}>
                    {(s) => (
                      <div class="perf__signal">
                        <strong>{s.title}</strong>
                        <p>{s.detail}</p>
                        <p class="perf__muted">Possible causes, most common first:</p>
                        <ul>
                          <For each={s.causes}>{(c) => <li>{c}</li>}</For>
                        </ul>
                      </div>
                    )}
                  </For>
                </Show>
              </Card>
            </Show>

            <Card title="Queries and slow lookups over time" hint="Bars are queries per slice; the line is the 95th percentile latency of that slice. Bars with a failed response are tinted.">
              <Timeline data={p()} />
            </Card>

            <div class="perf__grid">
              <Card title="Responses">
                <Show when={statuses().length > 0} fallback={<p class="perf__muted">No response codes recorded in this window yet.</p>}>
                  <Index each={statuses()}>{(e) => <ListItem headline={e()[0]} trailing={<span>{e()[1].toLocaleString()}</span>} />}</Index>
                </Show>
              </Card>
              <Card title="Sluice process" hint="Read from the Sluice process itself, not the whole machine.">
                <ListItem headline="Memory in use (RSS)" trailing={<span>{p().process.rss_mb ? `${p().process.rss_mb.toFixed(0)} MB` : '—'}</span>} />
                <ListItem headline="Go heap" trailing={<span>{p().process.heap_mb.toFixed(0)} MB</span>} />
                <ListItem headline="CPU" trailing={<span>{p().process.cpu_percent < 0 ? 'Measuring…' : `${p().process.cpu_percent.toFixed(1)}%`}</span>} />
                <ListItem headline="Goroutines" trailing={<span>{p().process.goroutines}</span>} />
              </Card>
            </div>

            <p class="perf__muted">{p().note}</p>
          </>
        )}
      </Show>
    </div>
  );
};
