import { For, Show, createSignal } from 'solid-js';
import { Banner, Button, Card, ListItem, Switch, Skeleton, Snackbar } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { ConfirmDialog } from '../../app/ConfirmDialog';
import { createPolledResource } from '../../app/poll';
import { errorText } from '../../app/configApply';

type Action = 'entries' | 'all' | 'mask' | null;

const size = (b: number) => (b > 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

/** Di mana data query disimpan, berapa lama, dan alat untuk menghapus atau menyamarkannya. */
export const PrivacyCard = () => {
  const [data, { refetch }] = createPolledResource(() => api.activityPrivacy(), 15000);
  const [action, setAction] = createSignal<Action>(null);
  const [note, setNote] = createSignal('');
  const [error, setError] = createSignal('');
  const [busyKeep, setBusyKeep] = createSignal(false);

  const toggleKeep = async (keep: boolean) => {
    setBusyKeep(true);
    setError('');
    try {
      await api.setKeepAggregates(keep);
      await refetch();
    } catch (err) {
      setError(errorText(err, 'Could not save this setting.'));
    } finally {
      setBusyKeep(false);
    }
  };

  const run = async () => {
    const a = action();
    if (a === 'mask') {
      const r = await api.anonymizeActivity();
      setNote(`Masked the client address of ${r.changed.toLocaleString()} stored ${r.changed === 1 ? 'entry' : 'entries'}.`);
    } else if (a) {
      await api.deleteActivity(a);
      setNote(a === 'all' ? 'Deleted all activity entries and totals.' : 'Deleted all activity entries.');
    }
    await refetch();
  };

  const COPY = {
    entries: { title: 'Delete activity entries?', body: 'Removes every stored activity entry (domain, client, response, country per query) and rewrites the file so the old data is overwritten. Totals are kept. The query log itself is not touched. This cannot be undone.', label: 'Delete entries' },
    all: { title: 'Delete entries and totals?', body: 'Removes every activity entry and resets the totals per service, country and block reason, so the Statistics page starts from zero. The query log itself is not touched. This cannot be undone.', label: 'Delete everything' },
    mask: { title: 'Mask stored client addresses?', body: 'Replaces the last part of every stored client IP address (for example 192.168.1.55 becomes 192.168.0.0). Entries then no longer tell devices apart by address. Names and client IDs are left alone. This cannot be undone.', label: 'Mask addresses' },
  } as const;

  return (
    <>
      <Show when={note()}>
        <Snackbar message={note()} />
      </Show>
      <Show when={error()}>
        <Banner message={error()} />
      </Show>

      <Show when={data()} fallback={<Skeleton label="privacy details" lines={4} />}>
        {(d) => (
          <>
            <Card title="Where your query data is stored" hint="Every place Sluice keeps per-query information, and how long it stays.">
              <For each={d().stores}>{(s) => <ListItem headline={s.name} supporting={s.holds} trailing={<span>{s.retention}</span>} />}</For>
              <p class="logs__hint">
                New queries are recorded with {d().anonymize_at_ingest ? 'a masked' : 'the full'} client address. Change this under “Anonymize client IP” above.
              </p>
            </Card>

            <Card title="Activity data" hint="Used by DNS analytics, destination countries, and block context.">
              <ListItem headline="Stored entries" supporting={d().oldest ? `Oldest from ${new Date(d().oldest).toLocaleString()}` : 'Nothing stored'} trailing={<span>{d().entries.toLocaleString()} · {size(d().file_bytes)}</span>} />
              <ListItem
                headline="Keep totals when the query log is cleared"
                supporting="Totals per service, country and block reason hold no domains or clients. Turn this off to reset them whenever the query log is cleared."
                trailing={<Switch label="Keep totals when the query log is cleared" checked={d().keep_aggregates} disabled={busyKeep()} onChange={(v) => void toggleKeep(v)} />}
              />
              <Show when={d().unmasked_clients > 0}>
                <ListItem
                  headline={`${d().unmasked_clients.toLocaleString()} stored entries still hold a full client address`}
                  supporting={d().anonymize_at_ingest ? 'They were recorded before anonymization was turned on.' : 'Anonymization is off, so new entries keep the full address too.'}
                  trailing={<Button variant="tonal" onClick={() => setAction('mask')}>Mask addresses</Button>}
                />
              </Show>
              <div class="logs__actions">
                <Button variant="outlined" icon="delete" onClick={() => setAction('entries')}>Delete entries</Button>
                <Button variant="danger" icon="delete_forever" onClick={() => setAction('all')}>Delete entries and totals</Button>
              </div>
              <p class="logs__hint">{d().note}</p>
            </Card>
          </>
        )}
      </Show>

      <ConfirmDialog
        open={action() !== null}
        title={action() ? COPY[action()!].title : ''}
        body={action() ? COPY[action()!].body : ''}
        confirmLabel={action() ? COPY[action()!].label : ''}
        danger={action() !== 'mask'}
        onClose={() => setAction(null)}
        onConfirm={run}
      />
    </>
  );
};
