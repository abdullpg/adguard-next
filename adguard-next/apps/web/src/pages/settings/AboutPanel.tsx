import { For, Show, createResource } from 'solid-js';
import { api } from '@adguard/api-client';
import { Card, ListItem } from '@adguard/ui';
import { useStream } from '../../app/stream';
import { humanDuration } from '../insights/compare';
import './about.css';

const ACTIVITY_RETENTION = '30 days';

const Value = (props: { children: unknown }) => <span class="settings__value">{props.children as string}</span>;

/** Ringkasan layanan yang sedang berjalan, semuanya dibaca dari server. Tidak ada angka bawaan selain retensi aktivitas. */
export const AboutPanel = () => {
  const { live } = useStream();
  const [status] = createResource(() => api.status().catch(() => null));
  const [dns] = createResource(() => api.dnsInfo().catch(() => null));
  const [qlog] = createResource(() => api.queryLogConfig().catch(() => null));
  const [stats] = createResource(() => api.statsConfig().catch(() => null));

  const retention = (c?: { enabled: boolean; interval: number } | null) =>
    !c ? '—' : c.enabled ? humanDuration(c.interval) : 'Off';

  return (
    <>
      <Card title="Service">
        <ListItem headline="Version" trailing={<Value>{status()?.version || '—'}</Value>} />
        <ListItem headline="State" trailing={<Value>{status() ? (status()!.running ? 'Running' : 'Stopped') : '—'}</Value>} />
        <ListItem headline="DNS port" trailing={<Value>{status()?.dns_port ?? '—'}</Value>} />
        <ListItem headline="Web port" trailing={<Value>{status()?.http_port ?? '—'}</Value>} />
        <ListItem headline="Live updates" supporting="One stream, refreshed every second" trailing={<Value>{live() ? 'Connected' : 'Polling'}</Value>} />
        <Show when={status()?.dns_addresses?.length}>
          <div class="about__block">
            <span class="about__label">Listening on</span>
            <For each={status()!.dns_addresses}>{(a) => <code>{a}</code>}</For>
          </div>
        </Show>
      </Card>

      <Card title="DNS">
        <Show when={dns()} fallback={<p class="about__muted">DNS settings could not be read.</p>}>
          {(d) => (
            <>
              <div class="about__block">
                <span class="about__label">Upstream resolvers</span>
                <For each={d().upstream_dns}>{(u) => <code>{u}</code>}</For>
              </div>
              <Show when={d().bootstrap_dns?.length}>
                <div class="about__block">
                  <span class="about__label">Bootstrap</span>
                  <For each={d().bootstrap_dns}>{(u) => <code>{u}</code>}</For>
                </div>
              </Show>
              <ListItem
                headline="DNSSEC"
                supporting="Sluice asks the upstream to validate. It does not validate signatures itself."
                trailing={<Value>{d().dnssec_enabled ? 'Requested' : 'Off'}</Value>}
              />
              <ListItem headline="Cache" trailing={<Value>{d().cache_enabled ? `${Math.round(d().cache_size / 1024)} KB` : 'Off'}</Value>} />
              <Show when={d().blocking_mode}>
                <ListItem headline="Blocking mode" trailing={<Value>{d().blocking_mode}</Value>} />
              </Show>
            </>
          )}
        </Show>
      </Card>

      <Card title="Data kept on this server">
        <ListItem headline="Query log" supporting="Every DNS request, with client and answer" trailing={<Value>{retention(qlog())}</Value>} />
        <ListItem headline="Statistics" supporting="Counters and top lists" trailing={<Value>{retention(stats())}</Value>} />
        <ListItem headline="Activity" supporting="Per-service and per-country totals" trailing={<Value>{ACTIVITY_RETENTION}</Value>} />
        <p class="about__muted">
          Nothing is sent to Sluice's developers. DNS questions leave this server only for the upstream resolvers listed above.
        </p>
      </Card>

      <Card title="Shortcuts">
        <ListItem headline="Command palette" trailing={<kbd class="about__kbd">Ctrl K</kbd>} />
        <ListItem headline="Close a window" trailing={<kbd class="about__kbd">Esc</kbd>} />
      </Card>
    </>
  );
};
