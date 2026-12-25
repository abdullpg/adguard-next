import { For, Match, Show, Switch, createResource, createSignal } from 'solid-js';
import { Banner, Button, Card, Tabs, type TabItem, Snackbar } from '@adguard/ui';
import { api, type Filter } from '@adguard/api-client';
import { BlocklistRow } from './components/BlocklistRow';
import { AddBlocklistForm } from './components/AddBlocklistForm';
import { CustomRulesCard } from './components/CustomRulesCard';
import { DnsRewritesCard } from './components/DnsRewritesCard';
import { ListTestCard } from './components/ListTestCard';
import './filters.css';

type Tab = 'blocklists' | 'allowlists' | 'custom' | 'rewrites';

const TABS: TabItem<Tab>[] = [
  { id: 'blocklists', label: 'Blocklists' },
  { id: 'allowlists', label: 'Allowlists' },
  { id: 'custom', label: 'Custom rules' },
  { id: 'rewrites', label: 'DNS rewrites' },
];

export const FiltersPage = () => {
  const [tab, setTab] = createSignal<Tab>('blocklists');
  const [status, { refetch }] = createResource(() => api.filteringStatus());
  const [adding, setAdding] = createSignal(false);
  const [message, setMessage] = createSignal('');
  const [error, setError] = createSignal('');
  const [refreshing, setRefreshing] = createSignal(false);

  /** Allowlist memakai daftar yang sama dengan blocklist, dengan flag whitelist. */
  const isAllow = () => tab() === 'allowlists';
  const lists = () => (isAllow() ? status()?.whitelist_filters ?? [] : status()?.filters ?? []);
  const active = () => lists().filter((l) => l.enabled).length;
  const kind = () => (isAllow() ? 'allowlist' : 'blocklist');

  const run = async (fn: () => Promise<unknown>, ok: string, fail: string) => {
    setError('');
    setMessage('');
    try {
      await fn();
      setMessage(ok);
    } catch {
      setError(fail);
    } finally {
      void refetch();
    }
  };

  const toggle = (filter: Filter, enabled: boolean) =>
    run(
      () => api.filterSetUrl(filter, enabled, isAllow()),
      `${filter.name} ${enabled ? 'enabled' : 'disabled'}.`,
      `Could not update "${filter.name}".`,
    );

  const remove = (filter: Filter) =>
    run(
      () => api.filterRemove(filter.url, isAllow()),
      `${filter.name} removed.`,
      `Could not remove "${filter.name}".`,
    );

  const add = async (name: string, url: string) => {
    await api.filterAdd(name, url, isAllow());
    setAdding(false);
    setMessage(`${name} added. Its rules load in the background.`);
    void refetch();
  };

  const refresh = async () => {
    setRefreshing(true);
    setError('');
    setMessage('');
    try {
      const r = await api.filterRefresh();
      setMessage(`Updated ${r.updated} list${r.updated === 1 ? '' : 's'}.`);
    } catch {
      setError('Could not update the lists. Try again in a moment.');
    } finally {
      setRefreshing(false);
      void refetch();
    }
  };

  return (
    <div class="filters">
      <Show when={status.error}>
        <Banner message="Could not load filter lists." action={{ label: 'Retry', onClick: () => void refetch() }} />
      </Show>
      <Show when={error()}>
        <Banner message={error()} />
      </Show>
      <Show when={message()}>
        <Snackbar message={message()} />
      </Show>

      <Tabs items={TABS} value={tab()} onChange={(t) => { setTab(t); setAdding(false); }} label="Filter sections" />

      <Switch>
        <Match when={tab() === 'blocklists' || tab() === 'allowlists'}>
          <div class="filters__toolbar">
            <Show when={!isAllow()}>
              <Button variant="text" icon="refresh" loading={refreshing()} disabled={refreshing()} onClick={refresh}>
                Update all
              </Button>
            </Show>
            <Button variant="filled" icon="add" disabled={adding()} onClick={() => setAdding(true)}>
              {isAllow() ? 'Add allowlist' : 'Add blocklist'}
            </Button>
          </div>

          <Show when={adding()}>
            <AddBlocklistForm kind={kind()} onAdd={add} onCancel={() => setAdding(false)} />
          </Show>

          <Card title={`${isAllow() ? 'Allowlists' : 'Blocklists'} · ${active()} of ${lists().length} active`}>
            <Show
              when={lists().length > 0}
              fallback={
                <p class="filters__empty">
                  {isAllow()
                    ? 'No allowlists. Domains listed here are never blocked.'
                    : 'No blocklists yet. Add one to start blocking.'}
                </p>
              }
            >
              <div class="filters__list">
                <For each={lists()}>
                  {(filter) => <BlocklistRow filter={filter} onToggle={toggle} onRemove={remove} />}
                </For>
              </div>
            </Show>
          </Card>

          <Show when={!isAllow()}>
            <ListTestCard onAdd={add} />
          </Show>
        </Match>
        <Match when={tab() === 'custom'}>
          <CustomRulesCard rules={status()?.user_rules ?? []} onSaved={() => refetch()} />
        </Match>
        <Match when={tab() === 'rewrites'}>
          <DnsRewritesCard />
        </Match>
      </Switch>
    </div>
  );
};
