import { For, Show, createResource, createSignal } from 'solid-js';
import { Banner, Button, Card, ListItem, Switch, TextField } from '@adguard/ui';
import { api, type ConfigImpact, type PolicyProfile } from '@adguard/api-client';
import './profiles.css';

/** Profil kebijakan: buat, hapus, dan pratinjau dampak penerapan ke klien. */
export const ProfilesPage = () => {
  const [profiles, { refetch }] = createResource(() => api.profiles().catch(() => null));
  const [name, setName] = createSignal('');
  const [filtering, setFiltering] = createSignal(true);
  const [target, setTarget] = createSignal('');
  const [clients, setClients] = createSignal('');
  const [preview, setPreview] = createSignal<ConfigImpact | null>(null);
  const [error, setError] = createSignal('');

  const save = async () => {
    setError('');
    try {
      await api.profileSave({ name: name().trim(), filtering_enabled: filtering() });
      setName('');
      void refetch();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the profile.');
    }
  };

  const remove = async (p: PolicyProfile) => {
    setError('');
    try {
      await api.profileDelete(p.name);
      void refetch();
    } catch {
      setError(`Could not delete ${p.name}.`);
    }
  };

  const runPreview = async () => {
    setError('');
    setPreview(null);
    try {
      const names = clients().split(',').map((s) => s.trim()).filter(Boolean);
      setPreview(await api.profilePreview(target(), names));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed.');
    }
  };

  return (
    <div class="profiles">
      <Show when={error()}>
        <Banner message={error()} />
      </Show>

      <Card title="Profiles">
        <Show when={(profiles() ?? []).length > 0} fallback={<p class="profiles__note">No profiles yet.</p>}>
          <For each={profiles()}>
            {(p) => (
              <ListItem
                headline={p.name}
                supporting={p.filtering_enabled ? 'Filtering on' : 'Filtering off'}
                trailing={<Button variant="text" onClick={() => remove(p)}>Delete</Button>}
              />
            )}
          </For>
        </Show>
        <div class="profiles__form">
          <TextField id="profile-name" name="name" label="New profile name" value={name()} onInput={(e) => setName(e.currentTarget.value)} />
          <div class="profiles__toggle">
            <span>Filtering on</span>
            <Switch label="Filtering on" checked={filtering()} onChange={setFiltering} />
          </div>
          <Button variant="filled" disabled={name().trim() === ''} onClick={save}>Save profile</Button>
        </div>
      </Card>

      <Card title="Preview applying a profile">
        <TextField id="profile-target" name="target" label="Profile name" value={target()} onInput={(e) => setTarget(e.currentTarget.value)} />
        <TextField id="profile-clients" name="clients" label="Client names, separated by commas" value={clients()} onInput={(e) => setClients(e.currentTarget.value)} />
        <Button variant="tonal" icon="visibility" onClick={runPreview}>Preview impact</Button>
        <Show when={preview()}>
          {(p) => (
            <>
              <ListItem headline="Clients changed" supporting={p().clients.changed.map((c) => `${c.name} (${c.fields.join(', ')})`).join('; ') || 'none'} />
              <ListItem headline="Restart needed" supporting={p().restart_required ? 'Yes' : 'No'} />
              <p class="profiles__note">Nothing is applied by the preview. Apply the change from each client's settings.</p>
            </>
          )}
        </Show>
      </Card>
    </div>
  );
};
