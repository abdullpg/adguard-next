import { For, Show, createMemo, createResource, createSignal } from 'solid-js';
import { Banner, Button, Card, ListItem, Switch, TextField, Snackbar } from '@adguard/ui';
import { api, type Client, type QueryLogItem } from '@adguard/api-client';
import { BLOCK_REASON_SET } from '../query-log/model';
import { ConfigApplyBar } from '../../app/ConfigApplyBar';
import { diffFields } from '../../app/configApply';
import { useConfigApply } from '../../app/useConfigApply';
import './clients.css';

export const ClientsPage = () => {
  const [data, { refetch }] = createResource(() => api.clients());
  // Aktivitas per perangkat dihitung dari query log terbaru. Klien dicocokkan lewat IP atau nama.
  const [activity] = createResource(() => api.queryLog({ limit: 500 }).then((r) => r.data).catch(() => [] as QueryLogItem[]));
  const activityFor = (client: Client) => {
    const keys = new Set([client.name, ...client.ids]);
    let total = 0;
    let blocked = 0;
    for (const item of activity() ?? []) {
      if (keys.has(item.client) || (item.client_info?.name && keys.has(item.client_info.name))) {
        total++;
        if (BLOCK_REASON_SET.has(item.reason)) blocked++;
      }
    }
    return { total, blocked };
  };
  const [editing, setEditing] = createSignal<Client | null>(null);
  const [error, setError] = createSignal('');
  const [notice, setNotice] = createSignal('');
  const [adding, setAdding] = createSignal(false);
  const [newName, setNewName] = createSignal('');
  const [newIds, setNewIds] = createSignal('');
  const [addError, setAddError] = createSignal('');
  const [saving, setSaving] = createSignal(false);
  const [confirmDelete, setConfirmDelete] = createSignal<string | null>(null);

  const addClient = async (e: SubmitEvent) => {
    e.preventDefault();
    const name = newName().trim();
    const ids = newIds().split(',').map((x) => x.trim()).filter(Boolean);
    if (!name || ids.length === 0) {
      setAddError('Give the client a name and at least one address.');

      return;
    }
    setSaving(true);
    setAddError('');
    try {
      await api.clientAdd({ name, ids, filtering_enabled: true, use_global_settings: true });
      setAdding(false);
      setNewName('');
      setNewIds('');
      void refetch();
    } catch {
      setAddError('Could not add the client. Check the address or whether the name is already used.');
    } finally {
      setSaving(false);
    }
  };

  const removeClient = async (name: string) => {
    setConfirmDelete(null);
    setError('');
    try {
      await api.clientDelete(name);
      void refetch();
    } catch {
      setError(`Could not remove ${name}.`);
    }
  };

  const list = () => data()?.clients ?? [];
  const detected = () => data()?.auto_clients ?? [];

  const toggleFiltering = async (client: Client, enabled: boolean) => {
    setError('');
    try {
      await api.clientUpdate(client.name, { ...client, filtering_enabled: enabled });
    } catch {
      setError(`Could not update ${client.name}.`);
    } finally {
      void refetch();
    }
  };

  return (
    <div class="clients">
      <Show when={data.error}>
        <Banner message="Could not load clients." action={{ label: 'Retry', onClick: () => void refetch() }} />
      </Show>
      <Show when={error()}>
        <Banner message={error()} />
      </Show>
      <Show when={notice()}>
        <Snackbar message={notice()} />
      </Show>

      <Card title={`Configured clients · ${list().length}`} action={<Button variant="filled" icon="add" disabled={adding()} onClick={() => setAdding(true)}>Add client</Button>}>
        <Show when={list().length > 0} fallback={<p class="clients__empty">No configured clients yet. Detected devices are listed below.</p>}>
          <div class="clients__list">
            <For each={list()}>
              {(client) => (
                <ListItem
                  leading={<span class="material-symbols-rounded client-icon" aria-hidden="true">devices</span>}
                  headline={client.name}
                  supporting={`${client.ids.join(' · ')} · ${activityFor(client).total} queries (last 500), ${activityFor(client).blocked} blocked`}
                  trailing={
                    <>
                      <Button variant="text" onClick={() => setEditing(client)}>Edit</Button>
                      <Show
                        when={confirmDelete() === client.name}
                        fallback={<Button variant="text" onClick={() => setConfirmDelete(client.name)}>Remove</Button>}
                      >
                        <Button variant="danger" onClick={() => removeClient(client.name)}>Confirm remove</Button>
                      </Show>
                      <Switch
                        label={`Filtering for ${client.name}`}
                        checked={client.filtering_enabled}
                        onChange={(on) => toggleFiltering(client, on)}
                      />
                    </>
                  }
                />
              )}
            </For>
          </div>
        </Show>
      </Card>

      <Show when={adding()}>
        <Card title="Add client">
          <form class="clients__form" onSubmit={addClient}>
            <TextField id="new-client-name" name="name" label="Name" value={newName()} onInput={(e) => setNewName(e.currentTarget.value)} />
            <TextField
              id="new-client-ids"
              name="ids"
              label="IP address, CIDR, or MAC (comma separated)"
              value={newIds()}
              onInput={(e) => setNewIds(e.currentTarget.value)}
              error={addError() || undefined}
            />
            <div class="clients__actions">
              <Button variant="text" onClick={() => setAdding(false)}>Cancel</Button>
              <Button type="submit" variant="filled" loading={saving()} disabled={saving()}>Add client</Button>
            </div>
          </form>
        </Card>
      </Show>

      <Card title={`Detected devices · ${detected().length}`}>
        <Show when={detected().length > 0} fallback={<p class="clients__empty">No devices detected yet.</p>}>
          <For each={detected()}>
            {(d) => <ListItem headline={d.name || d.ip} supporting={`${d.ip} · ${d.source}`} />}
          </For>
        </Show>
      </Card>

      <Show when={editing()}>
        {(client) => (
          <Card title={`Edit ${client().name}`} action={<Button variant="text" onClick={() => setEditing(null)}>Close</Button>}>
            <EditForm
              client={client()}
              onSaved={(note) => {
                setNotice(note);
                setEditing(null);
                void refetch();
              }}
            />
          </Card>
        )}
      </Show>
    </div>
  );
};

/** Jadwal yang menyalakan filtering sepanjang hari, setiap hari (dalam milidetik). */
const ALL_DAY = { start: 0, end: 86400000 };
const ALWAYS_ON_SCHEDULE = {
  time_zone: 'Local',
  sun: ALL_DAY,
  mon: ALL_DAY,
  tue: ALL_DAY,
  wed: ALL_DAY,
  thu: ALL_DAY,
  fri: ALL_DAY,
  sat: ALL_DAY,
};

const EditForm = (props: { client: Client; onSaved: (note: string) => void }) => {
  const [name, setName] = createSignal(props.client.name);
  const [alwaysOn, setAlwaysOn] = createSignal(props.client.filtering_schedule !== undefined);

  const yn = (v: boolean) => (v ? 'On' : 'Off');
  const changes = createMemo(() =>
    diffFields(
      { name: props.client.name, always: yn(props.client.filtering_schedule !== undefined) },
      { name: name().trim() || props.client.name, always: yn(alwaysOn()) },
      { name: 'Name', always: 'Always filter' },
    ),
  );

  const applier = useConfigApply(changes, async () => {
    const next = name().trim() || props.client.name;
    await api.clientUpdate(props.client.name, {
      ...props.client,
      name: next,
      filtering_schedule: alwaysOn() ? ALWAYS_ON_SCHEDULE : undefined,
    });
    props.onSaved(`${next} updated.`);

    return `${next} updated.`;
  });

  return (
    <div class="clients__form">
      <TextField id="client-name" name="name" label="Name" value={name()} onInput={(e) => setName(e.currentTarget.value)} />
      <Switch label="Always filter (on every day, all day)" checked={alwaysOn()} onChange={setAlwaysOn} />
      <p class="clients__empty">Filtering is forced on for this client at all times when on. Time ranges per day come later.</p>
      <ConfigApplyBar
        phase={applier.phase()}
        changes={changes()}
        problems={name().trim() ? [] : ['Give the client a name.']}
        error={applier.error()}
        note={applier.note()}
        onApply={applier.run}
        onDiscard={() => {
          setName(props.client.name);
          setAlwaysOn(props.client.filtering_schedule !== undefined);
        }}
      />
    </div>
  );
};
