import { Show } from 'solid-js';
import { api } from '@adguard/api-client';
import { Card } from '@adguard/ui';
import { createPolledResource } from '../../../app/poll';
import { navigate } from '../../../app/router';
import { formatNumber } from '../../../api/format';
import { snowflakeLabel } from '../../privacy/snowflakeLabel';

const mb = (bytes: number) => `${Math.round(bytes / 1048576)} MB`;

/** Pemakaian proses Sluice dan status Snowflake, diperbarui tiap 2 detik. */
export const SystemCard = () => {
  const [usage] = createPolledResource(() => api.sluiceResources(), 2000);
  const [flake] = createPolledResource(() => api.snowflakeStatus(), 3000);

  return (
    <Card title="Sluice on this device">
      <dl class="system">
        <div><dt>Memory</dt><dd>{usage() ? mb(usage()!.rss_bytes) : '…'}</dd><Show when={usage()}><small>Peak {mb(usage()!.peak_bytes)}</small></Show></div>
        <div><dt>CPU</dt><dd>{usage() ? `${usage()!.cpu_percent.toFixed(1)}%` : '…'}</dd><small>of one core</small></div>
        <div><dt>Duplicate rules skipped</dt><dd>{usage() ? formatNumber(usage()!.skipped_rules) : '…'}</dd><small>Blocking is unchanged</small></div>
        <div>
          <dt>Snowflake</dt>
          <dd><button type="button" class="system__link" onClick={() => navigate('privacy')}>{snowflakeLabel(flake())}</button></dd>
          <Show when={flake()?.ready}><small>{flake()!.active} connected, {flake()!.served} served, {flake()!.failed} failed</small></Show>
        </div>
      </dl>
    </Card>
  );
};
