import { For, Show, createResource, createSignal } from 'solid-js';
import { Banner, Button, Card, IconButton, ListItem, Switch, TextField, Skeleton } from '@adguard/ui';
import { api, type RewriteEntry } from '@adguard/api-client';

/** Redirect domain ke alamat lokal, misalnya nas.lan ke 192.168.1.20. Berlaku untuk semua klien. */
export const DnsRewritesCard = () => {
  const [entries, { refetch }] = createResource(() => api.rewriteList());
  const [settings, { refetch: refetchSettings }] = createResource(() => api.rewriteSettings());
  const [domain, setDomain] = createSignal('');
  const [answer, setAnswer] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');

  const valid = () => domain().trim().length > 0 && answer().trim().length > 0;

  const add = async () => {
    if (!valid()) return;
    setBusy(true);
    setError('');
    try {
      await api.rewriteAdd({ domain: domain().trim(), answer: answer().trim(), enabled: true });
      setDomain('');
      setAnswer('');
      refetch();
    } catch {
      setError('Could not add the rewrite. Check the domain and address.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (entry: RewriteEntry) => {
    setError('');
    try {
      await api.rewriteDelete(entry);
      refetch();
    } catch {
      setError('Could not remove the rewrite.');
    }
  };

  const toggle = async (entry: RewriteEntry, on: boolean) => {
    setError('');
    try {
      await api.rewriteUpdate(entry, { ...entry, enabled: on });
      refetch();
    } catch {
      setError('Could not change the rewrite.');
    }
  };

  const toggleAll = async (on: boolean) => {
    setError('');
    try {
      await api.rewriteSettingsUpdate({ enabled: on });
      refetchSettings();
    } catch {
      setError('Could not change rewrite settings.');
    }
  };

  return (
    <Card
      title="DNS rewrites"
      action={
        <Show when={settings()}>
          {(s) => <Switch label="Apply DNS rewrites" checked={s().enabled} onChange={toggleAll} />}
        </Show>
      }
    >
      <p class="rewrites__hint">Point a domain to a local address. The rule applies to every client.</p>

      <div class="rewrites__form">
        <TextField label="Domain" value={domain()} onInput={(e) => setDomain(e.currentTarget.value)} />
        <TextField label="Address or target" value={answer()} onInput={(e) => setAnswer(e.currentTarget.value)} />
        <Button variant="tonal" icon="add" loading={busy()} disabled={!valid() || busy()} onClick={add}>
          Add rewrite
        </Button>
      </div>

      <Show when={error()}>
        <Banner message={error()} />
      </Show>

      <Show when={entries()} fallback={<Skeleton label="rewrites" lines={4} />}>
        {(list) => (
          <Show when={list().length > 0} fallback={<p class="rewrites__hint">No rewrites yet.</p>}>
            <For each={list()}>
              {(entry) => (
                <ListItem
                  headline={entry.domain}
                  supporting={`→ ${entry.answer}`}
                  trailing={
                    <div class="rewrites__row">
                      <Switch
                        label={`Enable rewrite for ${entry.domain}`}
                        checked={entry.enabled ?? true}
                        onChange={(on) => toggle(entry, on)}
                      />
                      <IconButton label={`Remove ${entry.domain}`} icon="delete" onClick={() => remove(entry)} />
                    </div>
                  }
                />
              )}
            </For>
          </Show>
        )}
      </Show>
    </Card>
  );
};
