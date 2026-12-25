import { For, Show, createSignal } from 'solid-js';
import type { AppTrafficResp } from '@adguard/api-client';
import { Button, Card, Snackbar } from '@adguard/ui';
import { bytes, rate } from './format';
import { useDomainBlock } from './useDomainBlock';

/** Aplikasi di komputer ini dan alamat yang sedang dihubunginya. */
export const AppsTab = (props: { data: AppTrafficResp }) => {
  const block = useDomainBlock();
  const [picked, setPicked] = createSignal('');
  const [all, setAll] = createSignal(false);
  const conns = () => props.data.connections.filter((c) => !picked() || c.app === picked());
  const shown = () => (all() ? conns() : conns().slice(0, 25));

  return (
    <>
      <Card title="Applications" hint="This computer only. Select an application to see where it connects. With WARP on, its service also appears here, so the same data shows twice.">
        <Show when={props.data.apps.length > 0} fallback={<p class="traffic__empty">No traffic seen yet.</p>}>
          <div class="traffic__scroll">
            <table class="traffic__table">
              <thead><tr><th>Application</th><th>Download</th><th>Upload</th><th>Today</th><th>7 days</th><th>Connections</th></tr></thead>
              <tbody>
                <For each={props.data.apps}>
                  {(a) => (
                    <tr classList={{ 'is-picked': picked() === a.name }}>
                      <td>
                        <button type="button" class="traffic__pick" title={a.path} aria-pressed={picked() === a.name} onClick={() => setPicked(picked() === a.name ? '' : a.name)}>
                          {a.name}
                        </button>
                      </td>
                      <td data-label="Download">{rate(a.rx_bps)}</td>
                      <td data-label="Upload">{rate(a.tx_bps)}</td>
                      <td data-label="Today">{bytes(a.today.rx + a.today.tx)}</td>
                      <td data-label="7 days">{bytes(a.week.rx + a.week.tx)}</td>
                      <td data-label="Connections">{a.conns}</td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </Card>

      <Card
        title={picked() ? `Active addresses: ${picked()}` : 'Active addresses'}
        action={picked() ? <Button variant="text" onClick={() => setPicked('')}>Show all</Button> : undefined}
        hint="Connections that are open or had data in the last minute. A name appears only when it was resolved through Sluice."
      >
        <Show when={conns().length > 0} fallback={<p class="traffic__empty">No active connections.</p>}>
          <div class="traffic__scroll">
            <table class="traffic__table">
              <thead><tr><th>Address</th><th>Application</th><th>Port</th><th>Received</th><th>Sent</th><th>DNS</th></tr></thead>
              <tbody>
                <For each={shown()}>
                  {(c) => (
                    <tr>
                      <td class="traffic__address">{c.domain || c.remote_ip}<Show when={c.domain}><small>{c.remote_ip}</small></Show></td>
                      <td data-label="Application">{c.app}</td>
                      <td data-label="Port">{c.proto.toUpperCase()} {c.remote_port}</td>
                      <td data-label="Received">{bytes(c.rx)}</td>
                      <td data-label="Sent">{bytes(c.tx)}</td>
                      <td>
                        <Show when={c.domain && block.ready()}>
                          <Button variant="text" onClick={() => void block.toggle(c.domain)}>{block.label(c.domain)}</Button>
                        </Show>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
          <Show when={conns().length > 25}>
            <Button variant="text" onClick={() => setAll(!all())}>{all() ? 'Show fewer' : `Show all ${conns().length}`}</Button>
          </Show>
        </Show>
      </Card>
      <Show when={block.note()}>
        <Snackbar message={block.note()} />
      </Show>
    </>
  );
};
