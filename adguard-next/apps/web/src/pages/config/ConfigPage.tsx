import { For, Show, createResource, createSignal } from 'solid-js';
import { Banner, Button, Card, ListItem, Snackbar } from '@adguard/ui';
import { api, type ConfigImpact } from '@adguard/api-client';
import './config.css';

/** Ekspor config, daftar snapshot, perbandingan dengan config sekarang, dan rollback. */
export const ConfigPage = () => {
  const [snapshots, { refetch }] = createResource(() => api.snapshots().catch(() => null));
  const [diff, setDiff] = createSignal<{ id: string; impact: ConfigImpact } | null>(null);
  const [confirming, setConfirming] = createSignal<string | null>(null);
  const [message, setMessage] = createSignal('');
  const [error, setError] = createSignal('');

  const compare = async (id: string) => {
    setError('');
    try {
      setDiff({ id, impact: await api.snapshotDiff(id, 'current') });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not compare.');
    }
  };

  const rollback = async (id: string) => {
    setConfirming(null);
    setError('');
    try {
      const r = await api.snapshotRollback(id);
      setMessage(r.restart_required
        ? 'Rolled back. Restart AdGuard Home to apply the change. Your current users and TLS keys were kept.'
        : 'Rolled back.');
      void refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rollback failed.');
    }
  };

  return (
    <div class="config">
      <Show when={message()}>
        <Snackbar message={message()} />
      </Show>
      <Show when={error()}>
        <Banner message={error()} />
      </Show>

      <Card title="Export">
        <p class="config__note">Download the configuration. Passwords and TLS private keys are replaced with &lt;redacted&gt;.</p>
        <a class="link" href={api.configExportUrl} download="AdGuardHome.yaml">Download AdGuardHome.yaml</a>
      </Card>

      <Card title="Snapshots">
        <Show when={snapshots()} fallback={<p class="config__note">Snapshots are not available.</p>}>
          {(list) => (
            <Show when={list().length > 0} fallback={<p class="config__note">No snapshots yet. One is saved before each change.</p>}>
              <For each={list()}>
                {(s) => (
                  <ListItem
                    headline={new Date(s.time).toLocaleString()}
                    supporting={`${s.size.toLocaleString()} bytes`}
                    trailing={
                      <>
                        <Button variant="text" onClick={() => compare(s.id)}>Compare with now</Button>
                        <Show
                          when={confirming() === s.id}
                          fallback={<Button variant="outlined" onClick={() => setConfirming(s.id)}>Roll back</Button>}
                        >
                          <Button variant="danger" onClick={() => rollback(s.id)}>Confirm roll back</Button>
                        </Show>
                      </>
                    }
                  />
                )}
              </For>
            </Show>
          )}
        </Show>
      </Card>

      <Show when={diff()}>
        {(d) => (
          <Card title={`Changes from ${new Date(d().id.slice(0, 15).replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/, '$1-$2-$3T$4:$5:$6Z')).toLocaleString()} to now`}>
            <ListItem headline="Clients" supporting={`added ${d().impact.clients.added.length}, removed ${d().impact.clients.removed.length}, changed ${d().impact.clients.changed.length}`} />
            <ListItem headline="Filter lists" supporting={`added ${d().impact.filters.added.length}, removed ${d().impact.filters.removed.length}, toggled ${d().impact.filters.toggled.length}`} />
            <ListItem headline="Custom rules" supporting={`${d().impact.user_rules.before} → ${d().impact.user_rules.after}`} />
            <ListItem headline="DNS settings" supporting={d().impact.dns.length > 0 ? d().impact.dns.join(', ') : 'unchanged'} />
          </Card>
        )}
      </Show>
    </div>
  );
};
