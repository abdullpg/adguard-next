import { Show } from 'solid-js';
import { Banner, Card, ListItem, StatusPill, Skeleton, StaleNote } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';
import './DhcpPage.css';

/** Status DHCP bawaan Sluice. Hanya membaca. Mengubah rentang alamat bisa memutus jaringan, jadi belum ada di UI ini. */
export const DhcpPage = () => {
  const [dhcp, { staleSince }] = createPolledResource(() => api.dhcpStatus(), 5000);

  return (
    <div class="dhcp">
      <StaleNote since={staleSince()} />
      <Show when={!dhcp.error} fallback={<Banner message="DHCP status is not available. Sluice cannot run a DHCP server on Windows." />}>
      <Show when={dhcp()} fallback={<Skeleton label="DHCP status" lines={4} />}>
        {(d) => (
          <>
            <Card title="DHCP server">
              <ListItem
                headline="Status"
                trailing={<StatusPill tone={d().enabled ? 'on' : 'off'} label={d().enabled ? 'Running' : 'Off'} />}
              />
              <ListItem headline="Interface" trailing={<span>{d().interface_name || '—'}</span>} />
              <ListItem headline="Active leases" trailing={<span>{d().leases.length}</span>} />
              <ListItem headline="Static leases" trailing={<span>{d().static_leases.length}</span>} />
            </Card>
            <Banner message="Read only. Changing DHCP settings here is not available yet." />
          </>
        )}
      </Show>
      </Show>
    </div>
  );
};
