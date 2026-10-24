import { For, Index, Show } from 'solid-js';
import { Banner, Card, ListItem, Skeleton, StaleNote } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { toRows } from '../../api/format';
import { createPolledResource } from '../../app/poll';
import { onStreamChange, useStream } from '../../app/stream';
import { StatCards, type StatItem } from '../dashboard/components/StatCards';
import { TopList } from '../dashboard/components/TopList';
import { UpstreamCard } from '../dashboard/components/UpstreamCard';
import './statistics.css';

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

const CATEGORY_LABEL: Record<string, string> = {
  filter_list: 'Blocklist rules',
  malware: 'Malware & phishing',
  parental: 'Parental control',
  safesearch: 'Safe search rewrites',
  blocked_service: 'Blocked services',
  other: 'Other',
};

/**
 * Statistics: requests, blocking breakdown, and services grouped by the same
 * catalog Blocked services uses. Sluice only sees DNS, so this cannot show
 * per-site data volume or a precise ads-vs-trackers split — those would need
 * reading request bodies (AdGuard mobile does this via an on-device VPN).
 * "Data saved" is therefore an estimate, shown as one, not a measurement.
 */
export const StatisticsPage = () => {
  const { live } = useStream();
  const idle = { idle: live };
  const [summary, { refetch: refetchSummary, staleSince }] = createPolledResource(() => api.activitySummary(), 10000, idle);
  const [services, { refetch: refetchServices }] = createPolledResource(() => api.activityServices(), 10000, idle);
  // Backend lama tanpa endpoint ini: kartu negara tampil kosong, bukan error.
  const [countries, { refetch: refetchCountries }] = createPolledResource(() => api.activityCountries().catch(() => []), 10000, idle);
  const [stats, { refetch: refetchStats }] = createPolledResource(() => api.stats(), 10000, idle);
  onStreamChange((t) => t.rev.activity, () => {
    void refetchSummary();
    void refetchServices();
    void refetchCountries();
  });
  onStreamChange((t) => t.totals?.queries, refetchStats);

  const refresh = () => {
    void refetchSummary();
    void refetchServices();
    void refetchStats();
    void refetchCountries();
  };

  const requestItems = (): StatItem[] => {
    const s = summary();
    if (!s) return [];
    const rate = s.requests > 0 ? `${((s.blocked / s.requests) * 100).toFixed(1)}%` : '0%';
    return [
      { label: 'Requests', value: s.requests.toLocaleString() },
      { label: 'Blocked', value: s.blocked.toLocaleString() },
      { label: 'Block rate', value: rate },
      { label: 'Data saved (est.)', value: bytes(s.estimated_saved_bytes) },
    ];
  };

  const regionNames = (() => {
    try {
      return new Intl.DisplayNames(undefined, { type: 'region' });
    } catch {
      return null;
    }
  })();
  const byCountry = () =>
    (countries() ?? []).map((c) => ({ label: regionNames?.of(c.country) ?? c.country, value: c.requests }));

  const byRequests = () => (services() ?? []).map((s) => ({ label: s.service, value: s.requests }));
  const byBlocked = () =>
    (services() ?? [])
      .filter((s) => s.blocked > 0)
      .map((s) => ({ label: s.service, value: s.blocked }));

  return (
    <div class="statistics">
      <StaleNote since={staleSince()} />
      <Show when={summary()} fallback={<Skeleton label="statistics" lines={4} />}>
        {(s) => (
          <>
            <StatCards items={requestItems()} />

            <Card title="Blocked by reason">
              <Show
                when={Object.keys(s().blocked_by_category).length > 0}
                fallback={<p class="statistics__empty">No blocked requests yet.</p>}
              >
                <Index each={Object.entries(s().blocked_by_category)}>
                  {(e) => (
                    <ListItem headline={CATEGORY_LABEL[e()[0]] ?? e()[0]} trailing={<span>{e()[1].toLocaleString()}</span>} />
                  )}
                </Index>
              </Show>
              <p class="statistics__hint">
                Sluice only sees DNS queries, not page contents, so this groups by filtering reason rather than a
                precise ads-versus-trackers split. Data saved above is an estimate ({bytes(s().avg_bytes_per_block)} per
                blocked request), not a measurement.
              </p>
            </Card>
          </>
        )}
      </Show>

      <Show when={services()}>
        <div class="statistics__grid">
          <TopList title="Apps & services by requests" rows={byRequests()} icon="apps" />
          <TopList title="Apps & services blocked" rows={byBlocked()} tone="error" icon="block" />
        </div>
      </Show>

      <Show when={countries()}>
        <TopList
          title="Destination countries"
          rows={byCountry()}
          icon="public"
          hint="Where the first public address in each DNS answer is located, from the local DB-IP database. Counts only answers received since this feature started. Blocked and private answers have no country."
        />
      </Show>

      <Show when={stats()}>
        {(s) => (
          <div class="statistics__grid">
            <TopList title="Top blocked domains" rows={toRows(s().top_blocked_domains)} mono tone="error" icon="block" />
            <TopList title="Top queried domains" rows={toRows(s().top_queried_domains)} mono icon="travel_explore" />
            <TopList title="Top clients" rows={toRows(s().top_clients)} icon="devices" />
            <UpstreamCard rows={toRows(s().top_upstreams_avg_time)} />
          </div>
        )}
      </Show>

      <Show when={!summary() && !services() && !stats()}>
        <button type="button" onClick={refresh}>
          Retry
        </button>
      </Show>
    </div>
  );
};
