import { For, Show, createResource, createSignal } from 'solid-js';
import { Banner, Button, Card, Chip, ListItem, Skeleton, Snackbar } from '@adguard/ui';
import { api, type Anomaly } from '@adguard/api-client';
import { applyRuleAction } from '../query-log/actions';
import { deltaText, retentionProblem } from './compare';
import './insights.css';

const WINDOWS = [
  { ms: 3600000, label: '1 hour' },
  { ms: 86400000, label: '24 hours' },
];

const KIND_LABEL: Record<Anomaly['kind'], string> = {
  new_blocked: 'Newly among the most blocked',
  dga_like: 'Name looks generated',
};

/** Perbandingan periode dan anomali. Tidak ada aksi otomatis. */
export const InsightsPage = () => {
  const [windowMs, setWindowMs] = createSignal(WINDOWS[0].ms);
  const [message, setMessage] = createSignal('');
  const [dismissed, setDismissed] = createSignal<string[]>([]);
  const [cmp, { refetch: refetchCmp }] = createResource(windowMs, (ms) => api.statsCompare(ms).catch(() => null));
  const [cfg] = createResource(() => api.statsConfig().catch(() => null));
  const problem = () => (cfg() ? retentionProblem(cfg()!.interval, windowMs()) : null);
  const [anom, { refetch: refetchAnom }] = createResource(windowMs, (ms) => api.anomalies(ms).catch(() => null));

  // Backend bisa mengirim `anomalies: null` bila tidak ada temuan.
  const visible = () => (anom()?.anomalies ?? []).filter((x) => !dismissed().includes(x.domain));

  const block = async (domain: string) => {
    setMessage('');
    try {
      setMessage(await applyRuleAction(domain, 'block'));
    } catch {
      setMessage(`Could not block ${domain}.`);
    }
  };

  const pct = (prev: number, n: number) => deltaText(prev, n) ?? 'no earlier data';

  return (
    <div class="insights">
      <div class="insights__windows">
        <For each={WINDOWS}>
          {(w) => (
            <Chip selected={windowMs() === w.ms} onClick={() => setWindowMs(w.ms)}>{w.label}</Chip>
          )}
        </For>
      </div>

      <Show when={problem()}>{(p) => <Banner message={p()} />}</Show>

      <Show when={message()}>
        <Snackbar message={message()} />
      </Show>

      <Show when={cmp()} fallback={<Show when={!cmp.loading} fallback={<Skeleton label="comparison" lines={3} />}><Banner message="Comparison is not available. Check that the feature is enabled." /></Show>}>
        {(c) => (
          <Card title="This period compared with the previous one">
            <ListItem headline="DNS queries" supporting={`${c().current.dns_queries.toLocaleString()} now, ${c().previous.dns_queries.toLocaleString()} before`} trailing={<span>{pct(c().previous.dns_queries, c().delta.dns_queries_pct)}</span>} />
            <ListItem headline="Blocked" supporting={`${c().current.blocked.toLocaleString()} now, ${c().previous.blocked.toLocaleString()} before`} trailing={<span>{pct(c().previous.blocked, c().delta.blocked_pct)}</span>} />
            <ListItem headline="Block rate" supporting={`${c().current.block_rate_pct.toFixed(1)}% now`} trailing={<span>{c().previous.dns_queries > 0 ? `${c().delta.block_rate_points.toFixed(1)} points` : 'no earlier data'}</span>} />
            <p class="insights__note">{c().note}</p>
          </Card>
        )}
      </Show>

      <Show when={anom()} fallback={<Show when={!anom.loading} fallback={<Skeleton label="anomalies" lines={3} />}><Banner message="Anomalies are not available." /></Show>}>
        {(a) => (
          <Card title="Anomalies">
            <Show when={visible().length > 0} fallback={<p class="insights__note">Nothing unusual in this period.</p>}>
              <For each={visible()}>
                {(x) => (
                  <ListItem
                    headline={x.domain}
                    supporting={`${KIND_LABEL[x.kind]} · score ${Math.round(x.score * 100)}% · ${x.suggested_action}`}
                    trailing={
                      <>
                        <Button variant="tonal" icon="block" onClick={() => block(x.domain)}>Block</Button>
                        <Button variant="text" onClick={() => setDismissed([...dismissed(), x.domain])}>Dismiss</Button>
                      </>
                    }
                  />
                )}
              </For>
            </Show>
            <p class="insights__note">{a().note}</p>
          </Card>
        )}
      </Show>
    </div>
  );
};
