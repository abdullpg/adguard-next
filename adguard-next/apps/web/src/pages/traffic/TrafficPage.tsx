import { describeSeries } from '../../app/chartSummary';
import { For, Show, createMemo, createSignal } from 'solid-js';
import { Banner, Button, Card, ListItem, Switch, Tabs, type TabItem, Skeleton, StaleNote, Snackbar } from '@adguard/ui';
import { api, type SpeedtestState, type TrafficPoint } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';
import { onStreamChange, useStream } from '../../app/stream';
import './traffic.css';

type Source = 'warp' | 'uplink';

const SOURCES: TabItem<Source>[] = [
  { id: 'warp', label: 'WARP tunnel' },
  { id: 'uplink', label: 'Physical link' },
];

/** Ukuran byte dalam satuan biner, dengan dua angka desimal untuk satuan besar. */
const bytes = (n: number) => {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 2 : 1)} ${units[i]}`;
};

const rate = (bps: number) => `${bytes(Math.round(bps))}/s`;

const time = (ms: number) =>
  new Date(ms).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Grafik garis sederhana, tanpa pustaka. Dua seri: unduh dan unggah. */
const Chart = (props: { points: TrafficPoint[]; source: Source }) => {
  const W = 640;
  const H = 160;

  const series = createMemo(() => {
    const pick = (p: TrafficPoint) =>
      props.source === 'warp'
        ? [p.warp_rx_bps, p.warp_tx_bps]
        : [p.up_rx_bps, p.up_tx_bps];
    return props.points.map(pick);
  });

  const max = createMemo(() => Math.max(1, ...series().flat()));
  const [hover, setHover] = createSignal<number | null>(null);
  const move = (e: PointerEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const n = series().length;
    setHover(Math.round(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (n - 1)));
  };
  const key = (e: KeyboardEvent) => {
    const n = series().length;
    if (e.key === 'ArrowLeft') setHover((h) => Math.max(0, (h ?? n) - 1));
    else if (e.key === 'ArrowRight') setHover((h) => Math.min(n - 1, (h ?? -1) + 1));
    else if (e.key === 'Escape') setHover(null);
    else return;
    e.preventDefault();
  };

  const line = (idx: number) => {
    const n = series().length;
    if (n < 2) return '';
    return series()
      .map((v, i) => {
        const x = (i / (n - 1)) * W;
        const y = H - (v[idx] / max()) * (H - 8) - 4;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  return (
    <div class="traffic__chart">
      <Show when={series().length >= 2} fallback={<p class="traffic__empty">Collecting samples…</p>}>
        <div
          class="traffic__plot"
          tabindex="0"
          role="img"
          aria-label={`Traffic over time. Use left and right arrow keys to read each sample. ${describeSeries('Download', series().map((v) => v[0]), ' bit/s')} ${describeSeries('Upload', series().map((v) => v[1]), ' bit/s')}`}
          onPointerMove={move}
          onPointerLeave={() => setHover(null)}
          onKeyDown={key}
          onBlur={() => setHover(null)}
        >
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
            <polyline class="traffic__line traffic__line--down" points={line(0)} />
            <polyline class="traffic__line traffic__line--up" points={line(1)} />
            <Show when={hover() !== null}>
              <line class="traffic__cursor" x1={(hover()! / (series().length - 1)) * W} x2={(hover()! / (series().length - 1)) * W} y1="0" y2={H} vector-effect="non-scaling-stroke" />
            </Show>
          </svg>
          <Show when={hover() !== null}>
            <div class="traffic__tip" classList={{ 'is-right': hover()! < series().length / 2 }} style={{ left: `${(hover()! / (series().length - 1)) * 100}%` }} role="status">
              <strong>{time(props.points[hover()!].at)}</strong>
              <span><i class="traffic__swatch traffic__swatch--down" /> Download {rate(series()[hover()!][0])}</span>
              <span><i class="traffic__swatch traffic__swatch--up" /> Upload {rate(series()[hover()!][1])}</span>
            </div>
          </Show>
        </div>
        <div class="traffic__legend">
          <span class="traffic__swatch traffic__swatch--down" /> Download
          <span class="traffic__swatch traffic__swatch--up" /> Upload
          <span class="traffic__peak">Peak {rate(max())}</span>
        </div>
      </Show>
    </div>
  );
};

const INTERVALS: TabItem<string>[] = [
  { id: '30', label: '30 min' },
  { id: '60', label: '1 hour' },
  { id: '360', label: '6 hours' },
  { id: '1440', label: '24 hours' },
];

/** Speed test berkala. Nonaktif secara default, karena memakai bandwidth. */
const SpeedtestCard = () => {
  const [st, { refetch, mutate }] = createPolledResource(() => api.speedtest(), 10000);
  const [busy, setBusy] = createSignal(false);
  const [note, setNote] = createSignal('');

  const saveConfig = async (enabled: boolean, interval: number) => {
    setNote('');
    try {
      mutate(await api.speedtestConfig(enabled, interval));
    } catch {
      setNote('Could not save the speed test setting.');
    }
  };

  const runNow = async () => {
    setBusy(true);
    setNote('');
    try {
      await api.speedtestRun();
    } catch {
      setNote('Could not run the speed test. Another run may be in progress.');
    } finally {
      setBusy(false);
      void refetch();
    }
  };

  return (
    <Card title="Speed test">
      <Show when={st()} fallback={<Skeleton label="speed test" lines={4} />}>
        {(s) => (
          <>
            <ListItem
              headline="Scheduled speed test"
              supporting="Off by default. A test downloads 10 MB and uploads 2 MB, so it uses data."
              trailing={
                <Switch
                  label="Scheduled speed test"
                  checked={s().enabled}
                  onChange={(on) => saveConfig(on, s().interval_minutes)}
                />
              }
            />
            <div class="traffic__interval">
              <Tabs
                items={INTERVALS}
                value={String(s().interval_minutes)}
                onChange={(v) => saveConfig(s().enabled, Number(v))}
                label="Interval"
              />
            </div>
            <div class="traffic__run">
              <Button variant="tonal" icon="speed" loading={busy() || s().running} disabled={busy() || s().running} onClick={runNow}>
                Run now
              </Button>
            </div>
            <Show when={s().results.length > 0} fallback={<p class="traffic__empty">No results yet.</p>}>
              <ul class="traffic__list">
                {s()
                  .results.slice(-8)
                  .reverse()
                  .map((r) => (
                    <li>
                      <span>{time(r.at)}</span>
                      <span>↓ {r.down_mbps.toFixed(1)} Mbit/s</span>
                      <span>↑ {r.up_mbps.toFixed(1)} Mbit/s</span>
                      <span>{r.error ? r.error : 'ok'}</span>
                    </li>
                  ))}
              </ul>
            </Show>
          </>
        )}
      </Show>
      <Show when={note()}>
        <Snackbar message={note()} />
      </Show>
    </Card>
  );
};

/** Kecepatan live, total, info tunnel WARP, dan riwayat. Diperbarui saat ada sampel baru lewat stream, atau tiap 2 detik bila stream putus. */
export const TrafficPage = () => {
  const { live } = useStream();
  const [data, { refetch, staleSince }] = createPolledResource(() => api.traffic(), 2000, { idle: live });
  onStreamChange((t) => t.rev.traffic, refetch);
  const [source, setSource] = createSignal<Source>('warp');

  const current = () => data()?.current;
  const down = () => (source() === 'warp' ? current()?.warp_rx_bps ?? 0 : current()?.up_rx_bps ?? 0);
  const up = () => (source() === 'warp' ? current()?.warp_tx_bps ?? 0 : current()?.up_tx_bps ?? 0);
  const totals = () => data()?.totals;

  return (
    <div class="traffic">
      <StaleNote since={staleSince()} />
      <Show when={data()} fallback={<Skeleton label="traffic" lines={4} />}>
        {(d) => (
          <>
            <Show when={!d().warp_present && source() === 'warp'}>
              <Banner message="WARP interface is not up. Connect WARP in Settings to see tunnel traffic." />
            </Show>

            <For each={d().alerts}>{(alert) => <Banner message={alert} />}</For>

            <Tabs items={SOURCES} value={source()} onChange={setSource} label="Traffic source" />

            <div class="traffic__cards">
              <Card title="Download" hint="Current receive speed, refreshed every 2 seconds.">
                <p class="traffic__value">{rate(down())}</p>
              </Card>
              <Card title="Upload" hint="Current send speed, refreshed every 2 seconds.">
                <p class="traffic__value">{rate(up())}</p>
              </Card>
            </div>

            <Card title="Total since start" hint="Bytes counted on this interface since it came up. They reset when the interface restarts.">
              <ListItem
                headline="Downloaded"
                trailing={<span>{bytes(source() === 'warp' ? totals()?.warp_rx ?? 0 : totals()?.up_rx ?? 0)}</span>}
              />
              <ListItem
                headline="Uploaded"
                trailing={<span>{bytes(source() === 'warp' ? totals()?.warp_tx ?? 0 : totals()?.up_tx ?? 0)}</span>}
              />
              <ListItem hint="The real network interface that carries traffic when WARP is off or underneath it." headline="Physical link" trailing={<span>{d().uplink || '—'}</span>} />
            </Card>

            <Show when={source() === 'warp' && d().warp}>
              {(w) => (
                <Card title="WARP tunnel">
                  <ListItem hint="Round trip time to the WARP edge. Lower is better." headline="Latency" trailing={<span>{w().latency_ms} ms</span>} />
                  <ListItem hint="Estimated share of packets lost on the tunnel." headline="Estimated loss" trailing={<span>{w().loss_pct}%</span>} />
                  <ListItem hint="Tunnel protocol in use." headline="Protocol" trailing={<span>{w().protocol || '—'}</span>} />
                  <ListItem hint="Cloudflare data center your traffic exits through." headline="Colo" trailing={<span>{w().colo || '—'}</span>} />
                  <ListItem hint="When the tunnel last renewed its keys. A very old value can mean the tunnel is idle or stuck." headline="Last handshake" trailing={<span>{w().handshake || '—'}</span>} />
                </Card>
              )}
            </Show>

            <SpeedtestCard />

            <Card title="Last hour" hint="Hover or use the arrow keys on the chart to read each sample.">
              <Chart points={d().history} source={source()} />
              <Show when={d().history.length > 0}>
                <p class="traffic__hint">
                  Updated {time(d().history[d().history.length - 1].at)}. Samples are kept in memory, so history resets
                  when Sluice restarts.
                </p>
              </Show>
            </Card>

            <Show when={source() === 'warp' && d().warp_history.length > 0}>
              <Card title="WARP latency history">
                <ul class="traffic__list">
                  {d()
                    .warp_history.slice(-12)
                    .reverse()
                    .map((p) => (
                      <li>
                        <span>{time(p.at)}</span>
                        <span>{p.latency_ms} ms</span>
                        <span>loss {p.loss_pct}%</span>
                        <span>{p.colo || '—'}</span>
                      </li>
                    ))}
                </ul>
              </Card>
            </Show>
          </>
        )}
      </Show>
      <Show when={!data()}>
        <button type="button" onClick={() => void refetch()}>
          Retry
        </button>
      </Show>
    </div>
  );
};
