import { For, Show } from 'solid-js';
import { api, type AppTrafficResp } from '@adguard/api-client';
import { Button, Card, Skeleton, Snackbar } from '@adguard/ui';
import { toRows } from '../../api/format';
import { createPolledResource } from '../../app/poll';
import { TopList } from '../dashboard/components/TopList';
import { bytes } from './format';
import { useDomainBlock } from './useDomainBlock';

/** Domain yang lewat: byte dari komputer ini, jumlah permintaan DNS dari semua perangkat. */
export const DomainsTab = (props: { data: AppTrafficResp | undefined }) => {
  const block = useDomainBlock();
  const [stats] = createPolledResource(() => api.stats(), 10000);
  const domains = () => props.data?.domains.slice(0, 20) ?? [];

  return (
    <>
      <Card title="Data by domain today" hint="This computer only, for names resolved through Sluice. Addresses shared by several sites count under the last name looked up.">
        <Show when={domains().length > 0} fallback={<p class="traffic__empty">No data with a known domain yet.</p>}>
          <div class="traffic__scroll">
            <table class="traffic__table">
              <thead><tr><th>Domain</th><th>Received</th><th>Sent</th><th>DNS</th></tr></thead>
              <tbody>
                <For each={domains()}>
                  {(d) => (
                    <tr>
                      <td class="traffic__domain" style={{ '--share': `${((d.rx + d.tx) / Math.max(1, domains()[0]!.rx + domains()[0]!.tx)) * 100}%` }}>{d.domain}</td>
                      <td data-label="Received">{bytes(d.rx)}</td>
                      <td data-label="Sent">{bytes(d.tx)}</td>
                      <td>
                        <Show when={block.ready()}>
                          <Button variant="text" onClick={() => void block.toggle(d.domain)}>{block.label(d.domain)}</Button>
                        </Show>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </Card>

      <Show when={stats()} fallback={<Skeleton label="domain statistics" lines={4} />}>
        {(s) => (
          <div class="traffic__pair">
            <TopList title="Most queried, all devices" rows={toRows(s().top_queried_domains)} mono icon="travel_explore" />
            <TopList title="Most blocked, all devices" rows={toRows(s().top_blocked_domains)} mono tone="error" icon="block" />
          </div>
        )}
      </Show>

      <Show when={block.note()}>
        <Snackbar message={block.note()} />
      </Show>
    </>
  );
};
