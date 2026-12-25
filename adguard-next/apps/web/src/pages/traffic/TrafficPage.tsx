import { describeSeries } from '../../app/chartSummary';
import { For, Show, createMemo, createSignal } from 'solid-js';
import { Banner, Button, Card, ListItem, Switch, Tabs, type TabItem, Skeleton, StaleNote, Snackbar } from '@adguard/ui';
import { api, type SpeedtestState, type TrafficPoint } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';
import { onStreamChange, useStream } from '../../app/stream';
import { navigate } from '../../app/router';
import { AppsTab } from './AppsTab';
import { BrowserTraffic } from './BrowserTraffic';
import { DevicesTab } from './DevicesTab';
import { DomainsTab } from './DomainsTab';
import { bytes, rate } from './format';
import './traffic.css';

type Source = 'warp' | 'uplink';

const SOURCES: TabItem<Source>[] = [
  { id: 'warp', label: 'WARP tunnel' },
  { id: 'uplink', label: 'Physical link' },
];

/** Batas skala yang mudah dibaca: 1, 2, atau 5 kali pangkat sepuluh dalam satuannya, minimal 1 KB/s. */
export const niceRate = (bps: number) => {
  const unit = 1024 ** Math.max(1, Math.floor(Math.log(Math.max(1, bps)) / Math.log(1024)));
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1024].find((s) => s * unit >= bps)!;

  return step * unit;
};

const time = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const dateTime = (ms: number) =>
  new Date(ms).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Grafik garis sederhana, tanpa pustaka. Dua seri: unduh dan unggah. */
const Chart = (props: { points: TrafficPoint[]; source: Source }) => {
  const W = 640;
  const H = 240;

  const series = createMemo(() => {
    const pick = (p: TrafficPoint) =>
      props.source === 'warp'
        ? [p.warp_rx_bps, p.warp_tx_bps]
        : [p.up_rx_bps, p.up_tx_bps];
    return props.points.map(pick);
  });

  // Tiap arah punya skala sendiri, supaya unggahan kecil tetap terbaca di samping unduhan besar.
  const peak = createMemo(() => [0, 1].map((i) => niceRate(Math.max(0, ...series().map((v) => v[i]!)))));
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

  // Unduh tumbuh ke atas dan unggah ke bawah dari garis tengah, dengan skala yang sama.
  const MID = H / 2;
  const area = (idx: number) => {
    const n = series().length;
    if (n < 2) return '';
    const dir = idx === 0 ? -1 : 1;
    const pts = series().map((v, i) => `${((i / (n - 1)) * W).toFixed(1)},${(MID + dir * (v[idx]! / peak()[idx]!) * (MID - 4)).toFixed(1)}`);

    return `M0,${MID} L${pts.join(' L')} L${W},${MID} Z`;
  };

  return (
    <div class="traffic__chart">
      <Show when={series().length >= 2} fallback={<p class="traffic__empty">Collecting samples…</p>}>
        <div class="traffic__gauge">
        <div class="traffic__yaxis" aria-hidden="true">
          <span>{rate(peak()[0]!)}</span>
          <span>{rate(peak()[0]! / 2)}</span>
          <span>0</span>
          <span>{rate(peak()[1]! / 2)}</span>
          <span>{rate(peak()[1]!)}</span>
        </div>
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
            {[0, 0.25, 0.75, 1].map((f) => <line class="traffic__grid" x1="0" x2={W} y1={4 + f * (H - 8)} y2={4 + f * (H - 8)} vector-effect="non-scaling-stroke" />)}
            {[0, 1, 2, 3, 4, 5, 6].map((k) => <line class="traffic__grid" x1={(W * k) / 6} x2={(W * k) / 6} y1="0" y2={H} vector-effect="non-scaling-stroke" />)}
            <path class="traffic__area traffic__area--down" d={area(0)} />
            <path class="traffic__area traffic__area--up" d={area(1)} />
            <line class="traffic__mid" x1="0" x2={W} y1={MID} y2={MID} vector-effect="non-scaling-stroke" />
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
        </div>
        {/* Waktu nyata sampel di tiap garis tegak. */}
        <div class="traffic__times" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6].map((k) => (
            <span>{clock(props.points[Math.round(((props.points.length - 1) * k) / 6)]!.at)}</span>
          ))}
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
              <table class="traffic__table">
                <thead><tr><th>When</th><th>Download</th><th>Upload</th><th>Result</th></tr></thead>
                <tbody>
                  <For each={s().results.slice(-8).reverse()}>
                    {(r) => (
                      <tr>
                        <td>{dateTime(r.at)}</td>
                        <td>{r.down_mbps.toFixed(1)} Mbit/s</td>
                        <td>{r.up_mbps.toFixed(1)} Mbit/s</td>
                        <td>{r.error || 'Done'}</td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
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

type View = 'overview' | 'apps' | 'domains' | 'browser' | 'devices' | 'tests';

const VIEWS: TabItem<View>[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'apps', label: 'Apps' },
  { id: 'domains', label: 'Domains' },
  { id: 'browser', label: 'Browser' },
  { id: 'devices', label: 'Devices' },
  { id: 'tests', label: 'Speed test' },
];

/** Disimpan di modul, jadi tab terakhir tetap terpilih saat kembali ke halaman ini. */
const [view, setView] = createSignal<View>('overview');

/** Data per aplikasi dipakai tab Apps dan Domains; hanya diambil selama salah satunya terbuka. */
const AppViews = () => {
  const [data] = createPolledResource(() => api.trafficApps(), 2000);

  return (
    <Show when={data()} fallback={<Skeleton label="applications" lines={4} />}>
      {(d) => (
        <>
          <Show when={d().reason}>
            <Banner tone="warning" message={`${d().available ? 'Per application data has stopped' : 'Per application data is off'}: ${d().reason}.`} />
          </Show>
          <Show when={view() === 'apps'} fallback={<DomainsTab data={d()} />}>
            <AppsTab data={d()} />
          </Show>
        </>
      )}
    </Show>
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
      <Tabs items={VIEWS} value={view()} onChange={setView} label="Traffic view" />

      <Show when={view() === 'apps' || view() === 'domains'}>
        <AppViews />
      </Show>
      <Show when={view() === 'browser'}>
        <BrowserTraffic />
      </Show>
      <Show when={view() === 'devices'}>
        <DevicesTab />
      </Show>
      <Show when={view() === 'tests'}>
        <SpeedtestCard />
      </Show>

      <Show when={view() === 'overview'}>
        <Show when={data()} fallback={<Skeleton label="traffic" lines={4} />}>
          {(d) => (
            <>
              {/* Satu banner untuk semua peringatan, supaya grafik tidak terdorong ke bawah. */}
              <Show when={d().alerts.length > 0}>
                <Banner
                  tone="warning"
                  message={d().alerts.join(' ')}
                  action={d().alerts.some((a) => a.includes('WARP')) ? { label: 'Open WARP', onClick: () => navigate('warp') } : undefined}
                />
              </Show>

              <div class="traffic__overview">
                <Card title="Live traffic" hint="Last hour. Hover or use the arrow keys to read each sample.">
                  <Tabs items={SOURCES} value={source()} onChange={setSource} label="Traffic source" />
                  <dl class="traffic__now">
                    <div><dt><i class="traffic__swatch traffic__swatch--down" /> Download</dt><dd>{rate(down())}</dd></div>
                    <div><dt><i class="traffic__swatch traffic__swatch--up" /> Upload</dt><dd>{rate(up())}</dd></div>
                  </dl>
                  <Chart points={d().history} source={source()} />
                </Card>

                <Card title="Connection" hint="Totals count from when the network card last started.">
                  <dl class="traffic__facts">
                    <div><dt>Total downloaded</dt><dd>{bytes(source() === 'warp' ? totals()?.warp_rx ?? 0 : totals()?.up_rx ?? 0)}</dd></div>
                    <div><dt>Total uploaded</dt><dd>{bytes(source() === 'warp' ? totals()?.warp_tx ?? 0 : totals()?.up_tx ?? 0)}</dd></div>
                    <div><dt>Network card</dt><dd>{d().uplink || '—'}</dd></div>
                    <Show when={source() === 'warp' && d().warp}>
                      {(w) => (
                        <>
                          <div><dt>Latency</dt><dd>{w().latency_ms} ms</dd></div>
                          <div><dt>Estimated loss</dt><dd>{w().loss_pct}%</dd></div>
                          <div><dt>Protocol</dt><dd>{w().protocol || '—'}</dd></div>
                          <div><dt>Cloudflare location</dt><dd>{w().colo || '—'}</dd></div>
                          <div><dt>Last handshake</dt><dd>{w().handshake || '—'}</dd></div>
                        </>
                      )}
                    </Show>
                  </dl>
                </Card>
              </div>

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
      </Show>
      <Show when={view() === 'overview' && data.error}>
        <Banner tone="error" message="Could not load traffic data." action={{ label: 'Retry', onClick: () => void refetch() }} />
      </Show>
    </div>
  );
};
