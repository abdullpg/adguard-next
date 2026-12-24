import { describeSeries } from '../../app/chartSummary';
import { For, Index, Show, createMemo, createSignal } from 'solid-js';
import { Banner, Card, Chip, Skeleton, StaleNote } from '@adguard/ui';
import { api, type Performance } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';
import { onStreamChange, useStream } from '../../app/stream';
import { detectSignals } from '../../app/signals';
import './performance.css';

const WINDOWS = [
  { seconds: 900, label: '15 minutes' },
  { seconds: 3600, label: '1 hour' },
  { seconds: 86400, label: '24 hours' },
];

const ms = (n: number) => (n >= 100 ? `${Math.round(n)} ms` : n < 0.1 ? 'under 0.1 ms' : `${n.toFixed(1)} ms`);
const ERROR_CODES = ['SERVFAIL', 'REFUSED', 'FORMERR', 'NOTIMP', 'NONE', 'OTHER'];

const clock = (at?: number) => (at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');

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
        {[0, 0.25, 0.5, 0.75, 1].map((f) => <line class="perf-grid" x1="0" x2={W} y1={H - f * (H - 10)} y2={H - f * (H - 10)} vector-effect="non-scaling-stroke" />)}
        {[0, 1, 2, 3, 4, 5, 6].map((k) => <line class="perf-grid" x1={(W * k) / 6} x2={(W * k) / 6} y1="0" y2={H} vector-effect="non-scaling-stroke" />)}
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

  const failed = () => ERROR_CODES.reduce((a, c) => a + (perf()?.status[c] ?? 0), 0);
  // Tiga jalur sebuah query: cache, upstream, atau tidak perlu upstream sama sekali.
  const paths = () => {
    const p = perf()!;

    return [
      { id: 'cache', label: 'Answered from cache', value: p.cache.hits },
      { id: 'upstream', label: 'Asked an upstream server', value: Math.max(0, p.cache.known - p.cache.hits) },
      { id: 'local', label: 'Blocked or answered by Sluice', value: Math.max(0, p.queries - p.cache.known) },
    ];
  };
  const share = (n: number) => (perf()!.queries ? (n / perf()!.queries) * 100 : 0);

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

            <Card title="Where queries went" hint="Every query takes one of these paths.">
              <p class="perf__total"><strong>{p().queries.toLocaleString()}</strong> queries, {p().qps_avg.toFixed(2)} per second on average, {p().qps_peak.toFixed(1)} at the busiest</p>
              <div class="perf__split" aria-hidden="true">
                <For each={paths()}>{(x) => <i class={`perf__path--${x.id}`} style={{ width: `${share(x.value)}%` }} />}</For>
              </div>
              <ul class="perf__legend">
                <For each={paths()}>{(x) => <li><i class={`perf__path--${x.id}`} />{x.label}<strong>{Math.round(share(x.value))}%</strong><span class="perf__muted">{x.value.toLocaleString()}</span></li>}</For>
              </ul>
              <dl class="perf__figures">
                <div><dt>Half of answers within</dt><dd>{p().queries ? ms(p().resolved.p50) : '—'}</dd></div>
                <div><dt>95 in 100 within</dt><dd>{p().queries ? ms(p().resolved.p95) : '—'}</dd></div>
                <div><dt>99 in 100 within</dt><dd>{p().queries ? ms(p().resolved.p99) : '—'}</dd></div>
                <div><dt>Slowest</dt><dd>{p().queries ? ms(p().resolved.max) : '—'}</dd></div>
                <div><dt>Upstream only, 95 in 100</dt><dd>{p().queries ? ms(p().uncached.p95) : '—'}</dd></div>
                <div><dt>Failed</dt><dd classList={{ 'perf__bad': failed() > 0 }}>{failed().toLocaleString()}</dd></div>
              </dl>
            </Card>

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

            <Card title="Queries and slow lookups over time" hint="Each bar is a slice of the period. Bars with a failed response are tinted.">
              <Timeline data={p()} />
              <div class="perf__axis">
                <span>{clock(p().timeline[0]?.at)}</span>
                <span><i class="perf__key perf__key--bar" />Queries, up to {Math.max(0, ...p().timeline.map((b) => b.count)).toLocaleString()} per bar<i class="perf__key perf__key--line" />Slowest 5%, up to {ms(Math.max(0, ...p().timeline.map((b) => b.p95)))}</span>
                <span>Now</span>
              </div>
            </Card>

            <div class="perf__grid">
              <Card title="Responses">
                <Show when={statuses().length > 0} fallback={<p class="perf__muted">No response codes recorded in this window yet.</p>}>
                  <dl class="perf__figures">
                    <Index each={statuses()}>{(e) => <div><dt>{e()[0]}</dt><dd>{e()[1].toLocaleString()}</dd></div>}</Index>
                  </dl>
                </Show>
              </Card>
              <Card title="Sluice process" hint="Read from the Sluice process itself, not the whole machine.">
                <dl class="perf__figures">
                  <div><dt>Memory</dt><dd>{p().process.rss_mb ? `${p().process.rss_mb.toFixed(0)} MB` : '—'}</dd></div>
                  <div><dt>Go heap</dt><dd>{p().process.heap_mb.toFixed(0)} MB</dd></div>
                  <div><dt>CPU</dt><dd>{p().process.cpu_percent < 0 ? 'Measuring…' : `${p().process.cpu_percent.toFixed(1)}%`}</dd></div>
                  <div><dt>Goroutines</dt><dd>{p().process.goroutines}</dd></div>
                </dl>
              </Card>
            </div>

            <p class="perf__muted">{p().note}</p>
          </>
        )}
      </Show>
    </div>
  );
};
