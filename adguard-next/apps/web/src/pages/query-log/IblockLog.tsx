import { For, Show, createMemo, createSignal } from 'solid-js';
import { Banner, Card, Dialog, ListItem, StatusPill, TextField } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';
import './components/QueryRow.css';
import './components/QueryFilters.css';

const when = (time: string | number) =>
  new Date(time).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Permintaan yang diblokir ekstensi iBlock. Susunannya sama dengan tabel DNS. */
export const IblockLog = () => {
  const [events, { refetch }] = createPolledResource(() => api.iblockLog(), 5000);
  const [search, setSearch] = createSignal('');
  const [open, setOpen] = createSignal<{ label: string; value: string }[]>();
  const rows = createMemo(() => {
    const q = search().trim().toLowerCase();

    return (events() ?? []).filter((e) => !q || `${e.host} ${e.site} ${e.type} ${e.rule} ${e.list}`.toLowerCase().includes(q));
  });

  return (
    <div class="query-log">
      <div class="query-log__bar">
        <div class="query-filters">
          <TextField
            id="iblock-log-search"
            label="Search domain, site or rule"
            placeholder="Search domain, site or rule"
            leadingIcon="search"
            value={search()}
            onInput={(e) => setSearch(e.currentTarget.value)}
          />
        </div>
        <div class="query-log__live">{rows().length.toLocaleString()} blocked in the browser</div>
      </div>

      <Show when={events.error}>
        <Banner message="Could not load the iBlock log." action={{ label: 'Retry', onClick: () => void refetch() }} />
      </Show>

      <Dialog open={open() !== undefined} onClose={() => setOpen(undefined)} title="Why this was blocked" size="lg">
        <dl class="iblock-log__detail">
          <For each={open()}>
            {(f) => (
              <>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </>
            )}
          </For>
        </dl>
      </Dialog>

      <Card class="query-log__table">
        <div role="table" aria-label="Requests blocked by iBlock" style={{ '--ql-cols': '130px 1.2fr 2fr 72px 1.4fr 110px' }}>
          <div role="rowgroup">
            <div class="query-log__head" role="row">
              <span role="columnheader">Time</span>
              <span role="columnheader">Site</span>
              <span role="columnheader">Domain</span>
              <span role="columnheader">Type</span>
              <span role="columnheader">Rule</span>
              <span role="columnheader">Status</span>
            </div>
          </div>
          <div role="rowgroup">
            <Show
              when={rows().length > 0}
              fallback={<ListItem headline="Nothing recorded" supporting="Blocks appear a few seconds after iBlock makes them." />}
            >
              <For each={rows().slice(0, 200)}>
                {(e) => {
                  const show = () =>
                    setOpen([
                      { label: 'Time', value: when(e.time) },
                      { label: 'Domain', value: e.host },
                      { label: 'On site', value: e.site },
                      { label: 'Type', value: e.type },
                      { label: 'Rule', value: e.rule || 'No rule recorded' },
                      { label: 'Filter list', value: e.list || 'Unknown' },
                    ]);

                  return (
                    <div
                      class="query-row"
                      role="row"
                      tabindex="0"
                      onClick={show}
                      onKeyDown={(k) => {
                        if (k.key === 'Enter' || k.key === ' ') {
                          k.preventDefault();
                          show();
                        }
                      }}
                    >
                      <span class="query-row__time" role="cell">{when(e.time)}</span>
                      <span class="query-row__client" role="cell">{e.site}</span>
                      <span class="query-row__domain" role="cell">{e.host}</span>
                      <span class="query-row__type" role="cell">{e.type}</span>
                      <span class="query-row__answer iblock-log__rule" role="cell" title={e.list}>{e.rule || e.list}</span>
                      <span class="query-row__status" role="cell">
                        <StatusPill tone="blocked" label="Blocked" icon="block" />
                      </span>
                    </div>
                  );
                }}
              </For>
            </Show>
          </div>
        </div>
      </Card>
    </div>
  );
};
