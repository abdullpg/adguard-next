import { Show } from 'solid-js';
import { api } from '@adguard/api-client';
import { Button, Card, Skeleton } from '@adguard/ui';
import { formatNumber, toRows } from '../../api/format';
import { createPolledResource } from '../../app/poll';
import { navigate } from '../../app/router';
import { TopList } from '../dashboard/components/TopList';

/** Klien DNS. Byte perangkat lain tidak terlihat oleh server DNS. */
export const DevicesTab = () => {
  const [stats] = createPolledResource(() => api.stats(), 10000);

  return (
    <Show when={stats()} fallback={<Skeleton label="devices" lines={4} />}>
      {(s) => (
        <>
          <Card
            title="Devices"
            action={<Button variant="text" onClick={() => navigate('clients')}>Manage clients</Button>}
            hint="Sluice answers DNS for other devices but does not carry their data, so they have request counts and no byte counts."
          >
            <p class="traffic__total"><strong>{formatNumber(s().num_dns_queries)}</strong> DNS requests, {formatNumber(s().num_blocked_filtering)} blocked</p>
          </Card>
          <TopList title="Requests by device" rows={toRows(s().top_clients)} mono icon="devices" />
        </>
      )}
    </Show>
  );
};
