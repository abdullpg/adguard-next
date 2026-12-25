import { Show, createEffect, createSignal } from 'solid-js';
import { createPolledResource } from '../../app/poll';
import { api } from '@adguard/api-client';
import { Banner, Button } from '@adguard/ui';
import { blockRate, formatNumber, secondsAsMs } from '../../api/format';
import { useStream } from '../../app/stream';
import { certDaysLeft } from '../encryption/expiry';
import { navigate } from '../../app/router';
import { ProtectionCard } from './components/ProtectionCard';
import { ProtectionModules } from './components/ProtectionModules';
import { StatCards, type StatItem } from './components/StatCards';
import { QueriesChart } from './components/QueriesChart';
import { Donut } from './components/Donut';
import { SystemCard } from './components/SystemCard';
import { useBrowserStats } from '../iblock/useBrowserStats';
import './dashboard.css';

const PAUSE_MS = 30 * 60 * 1000;

export const DashboardPage = () => {
  const [status, { refetch: refetchStatus }] = createPolledResource(() => api.status(), 5000);
  const [tls] = createPolledResource(() => api.tlsStatus(), 3600000);
  const certLeft = () => (tls()?.enabled ? certDaysLeft(tls()?.not_after) : null);
  const [stats, { refetch: refetchStats }] = createPolledResource(() => api.stats(), 5000);

  const browser = useBrowserStats();
  const { tick, live } = useStream();
  // Angka kartu: stream bila tersambung, kalau tidak data polling.
  const liveTick = () => (live() ? tick() : undefined);
  const totals = () => liveTick()?.totals;

  const [updatedAt, setUpdatedAt] = createSignal<number>();
  // Penanda kesegaran: waktu terakhir data stats benar-benar diterima dari server.
  createEffect(() => {
    if (stats()) setUpdatedAt(Date.now());
  });

  const refresh = () => {
    void refetchStatus();
    void refetchStats();
  };

  const setProtection = async (enabled: boolean) => {
    await api.setProtection(enabled, enabled ? 0 : PAUSE_MS);
    refresh();
  };

  const error = () => status.error ?? stats.error;

  return (
    <div class="dashboard">
      <Show when={(certLeft() ?? 99) < 30}>
        <Banner tone="warning" message={certLeft()! < 0 ? 'The encryption certificate has expired.' : `The encryption certificate expires in ${certLeft()} days.`} action={{ label: 'Open encryption', onClick: () => navigate('encryption') }} />
      </Show>
      <Show when={!error()} fallback={<Banner message={`Could not load dashboard data: ${(error() instanceof Error ? (error() as Error).message : String(error()))}`} action={{ label: 'Retry', onClick: refresh }} />}>
        <ProtectionModules
          action={
            <Show when={status()}>
              {(s) => (
                <ProtectionCard
                  enabled={liveTick()?.protection_enabled ?? s().protection_enabled}
                  pausedMs={liveTick()?.protection_disabled_ms ?? s().protection_disabled_duration}
                  onPause={() => setProtection(false)}
                  onResume={() => setProtection(true)}
                  updatedAt={(liveTick()?.protection_enabled ?? s().protection_enabled) ? 'Protection active' : `Paused, ${Math.round((liveTick()?.protection_disabled_ms ?? s().protection_disabled_duration) / 60000)} min left`}
                />
              )}
            </Show>
          }
        />

        <Show when={stats()}>
          {(s) => {
            // Fungsi, bukan nilai: dibaca ulang setiap data baru tiba, jadi kartu ikut berubah.
            const items = (): StatItem[] => {
              const q = totals()?.queries ?? s().num_dns_queries;
              const b = totals()?.blocked ?? s().num_blocked_filtering;
              const avg = totals()?.avg_processing_time ?? s().avg_processing_time;

              return [
                { label: 'Queries', value: formatNumber(q), icon: 'dns', tone: 'primary', hint: `${q.toLocaleString()} DNS requests answered in this period.` },
                { label: 'Blocked', value: formatNumber(b), icon: 'block', tone: 'error', hint: `${b.toLocaleString()} requests matched a filter rule.` },
                { label: 'Block rate', value: blockRate(b, q), icon: 'percent', tone: 'warning', hint: 'Share of requests that were blocked. A higher or lower rate is not good or bad by itself.' },
                { label: 'Average response', value: secondsAsMs(avg), icon: 'speed', tone: 'success', hint: 'Average time Sluice took to answer, including the upstream lookup.' },
              ];
            };
            return (
              <>
                <StatCards items={items()} />
                <div class="dashboard__pair">
                  <QueriesChart
                    title={`DNS, ${s().dns_queries.length} ${s().time_units}`}
                    total={s().dns_queries}
                    blocked={s().blocked_filtering}
                    unit={s().time_units}
                    updatedAt={updatedAt()}
                    onDrill={(w) => navigate('query-log', { from: w.from, to: w.to })}
                    average={`Total: ${formatNumber(s().dns_queries.reduce((a, b) => a + b, 0))}`}
                  />
                  <Donut
                    title="DNS answers"
                    center={blockRate(totals()?.blocked ?? s().num_blocked_filtering, totals()?.queries ?? s().num_dns_queries)}
                    caption="blocked"
                    slices={[
                      { label: 'Allowed', value: Math.max(0, (totals()?.queries ?? s().num_dns_queries) - (totals()?.blocked ?? s().num_blocked_filtering)), color: 'var(--primary)' },
                      { label: 'Blocked', value: totals()?.blocked ?? s().num_blocked_filtering, color: 'var(--error)' },
                    ]}
                  />
                </div>
                <div class="dashboard__pair">
                  <QueriesChart
                    title={s().time_units === 'days' ? 'iBlock, 30 days' : 'iBlock, 24 hours'}
                    single="Blocked in this browser"
                    total={s().time_units === 'days' ? browser.daily() : browser.hourly()}
                    blocked={[]}
                    unit={s().time_units}
                    average={`Since install: ${formatNumber(browser.blocked())}`}
                  />
                  <Donut
                    title="iBlock top domains"
                    center={formatNumber(browser.recent())}
                    caption="in history"
                    slices={[
                      ...browser.top().slice(0, 3).map(([label, value], i) => ({ label, value, color: ['var(--error)', 'var(--primary)', 'var(--on-surface-variant)'][i] })),
                      { label: 'Other', value: Math.max(0, browser.recent() - browser.top().slice(0, 3).reduce((a, [, n]) => a + n, 0)), color: 'var(--outline-variant)' },
                    ]}
                  />
                </div>
                <SystemCard />
                <div class="dashboard__more">
                  <span class="dashboard__live" data-live={live()}>{live() ? 'Live, updated every second' : 'Updated every 5 seconds'}</span>
                  <Button variant="text" icon="bar_chart" onClick={() => navigate('statistics')}>
                    View domains, clients, and services in Statistics
                  </Button>
                </div>
              </>
            );
          }}
        </Show>
      </Show>
    </div>
  );
};
