import { Show } from 'solid-js';
import { Card, ListItem, Skeleton, StaleNote } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';
import { navigate } from '../../app/router';
import { WarpPanel } from './WarpPanel';
import './warp.css';

const time = (ms: number) => new Date(ms).toLocaleTimeString();

/** WARP: kesehatan tunnel (bukan kesehatan internet umum) dan kontrol koneksi. */
export const WarpPage = () => {
  // Latensi dan loss berasal dari pengukur tunnel di /traffic, bukan dari uji situs web.
  const [traffic, { staleSince }] = createPolledResource(() => api.traffic(), 5000);

  return (
    <div class="warp">
      <WarpPanel />

      <StaleNote since={staleSince()} />
      <Show when={traffic()} fallback={<Skeleton label="tunnel health" lines={3} />}>
        {(t) => (
          <Card title="Tunnel health" hint="Measured on the WARP tunnel only. It says nothing about the rest of your internet connection.">
            <Show
              when={t().warp}
              fallback={<ListItem headline="No tunnel measurements" supporting="The WARP interface is not up. Connect WARP to start measuring." />}
            >
              {(w) => (
                <>
                  <ListItem hint="Round trip time to the WARP edge. Lower is better." headline="Latency" trailing={<span>{w().latency_ms} ms</span>} />
                  <ListItem hint="Estimated share of packets lost on the tunnel." headline="Estimated loss" trailing={<span>{w().loss_pct}%</span>} />
                  <ListItem hint="Cloudflare data center your traffic exits through." headline="Colo" trailing={<span>{w().colo || '—'}</span>} />
                  <ListItem headline="Last measurement" trailing={<span>{time(w().at)}</span>} />
                </>
              )}
            </Show>
            <p class="warp__note">
              History is kept in memory and resets when Sluice restarts.{' '}
              <button type="button" class="warp__link" onClick={() => navigate('traffic')}>View throughput and latency history</button>
            </p>
          </Card>
        )}
      </Show>
    </div>
  );
};
