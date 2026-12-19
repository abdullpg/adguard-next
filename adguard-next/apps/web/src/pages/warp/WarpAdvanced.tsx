import { For, Show, createSignal } from 'solid-js';
import { Button, Card, IconButton, Select, TextField, Snackbar } from '@adguard/ui';
import { api, type WarpTunnel } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';

const PROTOCOLS = [
  { value: 'MASQUE', label: 'MASQUE' },
  { value: 'WireGuard', label: 'WireGuard' },
];
const MASQUE = [
  { value: '', label: 'Not set' },
  { value: 'h3-with-h2-fallback', label: 'HTTP/3, fallback HTTP/2' },
  { value: 'h3-only', label: 'HTTP/3 only' },
  { value: 'h2-only', label: 'HTTP/2 only' },
];

/** Transport tunnel dan pengecualian per alamat IP. */
export const WarpAdvanced = () => {
  const [tunnel, { mutate: setTunnel }] = createPolledResource(() => api.warpTunnel(), 15000);
  const [ips, { mutate: setIps }] = createPolledResource(() => api.warpSplitIPs(), 15000);
  const [busy, setBusy] = createSignal(false);
  const [note, setNote] = createSignal('');
  const [ip, setIp] = createSignal('');

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    setNote('');
    try {
      await action();
    } catch {
      setNote(failure);
    } finally {
      setBusy(false);
    }
  };

  const save = (patch: Partial<WarpTunnel>) =>
    run(async () => void setTunnel(await api.warpTunnelSet(patch)), 'Could not change the WARP transport.');

  const addIp = () =>
    ip().trim() &&
    run(async () => {
      setIps(await api.warpSplitIPAdd(ip().trim()));
      setIp('');
    }, 'Could not add it. Enter a valid IP address or CIDR.');

  return (
    <>
      <Card title="Transport">
        <p class="split-desc">Changing these reconnects WARP for a few seconds.</p>
        <Select id="warp-protocol" label="Protocol" disabled={busy()} value={tunnel()?.protocol ?? ''} options={PROTOCOLS} onChange={(v) => void save({ protocol: v })} />
        <Select id="warp-masque" label="MASQUE mode" disabled={busy() || tunnel()?.protocol === 'WireGuard'} value={tunnel()?.masque ?? ''} options={MASQUE} onChange={(v) => void save({ masque: v })} />
      </Card>

      <Card title="Excluded IPs">
        <p class="split-desc">These addresses see your real IP. Includes addresses pinned automatically from the host list.</p>
        <Show when={(ips()?.hosts.length ?? 0) > 0} fallback={<p class="split-empty">None.</p>}>
          <div class="split-hosts">
            <For each={ips()?.hosts}>
              {(entry) => (
                <span class="split-host">
                  <span class="split-host__label">{entry}</span>
                  <IconButton
                    icon="close"
                    label={`Remove ${entry}`}
                    disabled={busy()}
                    onClick={() => void run(async () => void setIps(await api.warpSplitIPRemove(entry)), `Could not remove ${entry}.`)}
                  />
                </span>
              )}
            </For>
          </div>
        </Show>
        <div class="split-add">
          <TextField id="split-ip-input" label="Add IP or CIDR" placeholder="203.0.113.7 or 203.0.113.0/24" value={ip()} disabled={busy()} onInput={(e) => setIp(e.currentTarget.value)} onKeyDown={(e) => e.key === 'Enter' && void addIp()} />
          <Button variant="filled" loading={busy()} disabled={busy() || !ip().trim()} onClick={() => void addIp()}>Add</Button>
        </div>
        <Show when={note()}>
          <Snackbar message={note()} />
        </Show>
      </Card>
    </>
  );
};
