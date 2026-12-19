import { For, Show, createEffect, createMemo, createResource, createSignal, on, onCleanup } from 'solid-js';
import type { QueryLogItem } from '@adguard/api-client';
import { QueryDetail } from './components/QueryDetail';
import { Banner, Button, Card, Checkbox, Dialog, ListItem, Popover, Snackbar } from '@adguard/ui';
import { COLUMNS, gridTemplate, loadHidden, saveHidden, type ColId } from './columns';
import { api } from '@adguard/api-client';
import { QueryFilters, type StatusFilter } from './components/QueryFilters';
import { QueryRow } from './components/QueryRow';
import { toRow } from './model';
import { navigate, routeParams } from '../../app/router';
import { openSettings } from '../../app/settingsDialog';
import { windowLabel } from '../../app/timeWindow';
import './query-log.css';

export const QueryLogPage = () => {
  const [search, setSearch] = createSignal('');
  const [status, setStatus] = createSignal<StatusFilter>('all');
  // Deep link dari grafik: #/query-log?from=<ms>&to=<ms>. Jendela waktu memfilter di klien;
  // `older_than` membuat server mengembalikan entri sebelum akhir jendela, bukan 200 terbaru.
  const span = () => {
    const p = routeParams();
    const from = Number(p.get('from'));
    const to = Number(p.get('to'));

    return from > 0 && to > from ? { from, to } : null;
  };
  const [log, { refetch }] = createResource(
    () => routeParams().toString(),
    () => {
      const w = span();

      return api.queryLog({ limit: 200, older_than: w ? new Date(w.to).toISOString() : undefined });
    },
  );
  // Grafik memakai statistik yang disimpan lebih lama daripada query log, jadi jendela lama bisa kosong.
  const [logConfig] = createResource(() => api.queryLogConfig());
  const expired = () => {
    const w = span();
    const keep = logConfig()?.interval;

    return !!w && !!keep && w.to < Date.now() - keep;
  };
  const keptFor = () => {
    const hours = Math.round((logConfig()?.interval ?? 0) / 3600000);

    return hours > 48 ? `${Math.round(hours / 24)} days` : `${hours} hours`;
  };
  const [hidden, setHidden] = createSignal<ColId[]>(loadHidden());
  const toggleColumn = (id: ColId, show: boolean) => {
    const next = show ? hidden().filter((c) => c !== id) : [...hidden(), id];
    setHidden(next);
    saveHidden(next);
  };
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [notice, setNotice] = createSignal('');
  const [live, setLive] = createSignal(true);
  const [liveItems, setLiveItems] = createSignal<QueryLogItem[]>([]);
  const [streamState, setStreamState] = createSignal<'live' | 'paused' | 'reconnecting'>('paused');
  // Ids delivered over the live stream, so only genuinely new rows play the
  // entrance animation, not every row on every re-render (a filter change,
  // for instance, must never replay it for rows that were already there).
  const [newIds, setNewIds] = createSignal<ReadonlySet<string>>(new Set());

  // Stream server-sent events dari /control/querylog/stream. Browser menyambung ulang sendiri.
  createEffect(
    on(live, (on) => {
      if (!on) {
        setStreamState('paused');

        return;
      }
      const es = new EventSource('/control/querylog/stream');
      es.addEventListener('entry', (e) => {
        setStreamState('live');
        const item = JSON.parse((e as MessageEvent).data) as QueryLogItem;
        setLiveItems((prev) => [item, ...prev].slice(0, 200));
        setNewIds((prev) => new Set(prev).add(toRow(item).id));
      });
      es.onopen = () => setStreamState('live');
      es.onerror = () => setStreamState('reconnecting');
      onCleanup(() => es.close());
    }),
  );

  const rows = createMemo(() => {
    const q = search().trim().toLowerCase();
    const w = span();
    const inWindow = (t: string) => !w || (new Date(t).getTime() >= w.from && new Date(t).getTime() < w.to);
    const all = [...(w ? [] : liveItems()), ...(log()?.data ?? [])].filter((i) => inWindow(i.time)).map(toRow);
    return all.filter(
      (r) =>
        (status() === 'all' || r.status === status()) &&
        (!q || r.domain.includes(q) || r.client.toLowerCase().includes(q)),
    );
  });

  const selectedRow = createMemo(() => rows().find((r) => r.id === selectedId()));

  return (
    <div class="query-log">
      <div class="query-log__bar">
      <QueryFilters onSearch={setSearch} status={status()} onStatus={setStatus} />
      <div class="query-log__toolbar">
        <Popover label="Choose columns" trigger={<>Columns</>}>
          <For each={COLUMNS}>
            {(c) => <Checkbox label={c.label} checked={!hidden().includes(c.id)} onChange={(on) => toggleColumn(c.id, on)} />}
          </For>
          <Checkbox label="Domain" checked disabled helper="Always shown" onChange={() => {}} />
        </Popover>
      </div>

      <div class="query-log__live">
        <span class={`query-log__dot is-${streamState()}`} aria-hidden="true" />
        <span>{streamState() === 'live' ? 'Live' : streamState() === 'reconnecting' ? 'Reconnecting…' : 'Paused'}</span>
        <Button variant="text" onClick={() => setLive(!live())}>{live() ? 'Pause' : 'Resume'}</Button>
      </div>
      </div>

      <Show when={span()}>
        {(w) => (
          <Banner
            message={`Showing queries from ${windowLabel(w(), new Date(w().to).getTime() - w().from > 3600_000 ? 'days' : 'hours')}. The log holds at most 200 entries per request, so very busy periods may be cut off.`}
            action={{ label: 'Show all', onClick: () => navigate('query-log') }}
          />
        )}
      </Show>

      <Show when={log.error}>
        <Banner message="Could not load the query log." action={{ label: 'Retry', onClick: () => void refetch() }} />
      </Show>

      <Show when={notice()}>
        <Snackbar message={notice()} />
      </Show>

      <Dialog open={selectedId() !== null} onClose={() => setSelectedId(null)} title={selectedRow()?.domain ?? 'Query details'} size="lg">
        <Show when={selectedRow()} fallback={<p class="query-log__notice">This entry is no longer in the list.</p>}>
          {(row) => (
            <QueryDetail
              row={row()}
              onChanged={(message) => {
                setNotice(message);
                void refetch();
              }}
            />
          )}
        </Show>
      </Dialog>

      <Card class="query-log__table">
        <div role="table" aria-label="DNS queries" data-hide={hidden().join(' ')} style={{ '--ql-cols': gridTemplate(hidden()) }}>
        <div role="rowgroup">
        <div class="query-log__head" role="row">
          <span role="columnheader" data-col="time">Time</span>
          <span role="columnheader" data-col="client">Client</span>
          <span role="columnheader">Domain</span>
          <span role="columnheader" data-col="type">Type</span>
          <span role="columnheader" data-col="answer">Answer</span>
          <span role="columnheader" data-col="status">Status</span>
        </div>
        </div>

        <div role="rowgroup">
          <Show
            when={rows().length > 0}
            fallback={
              <ListItem
                headline={expired() ? 'This period is no longer in the query log' : 'No matching DNS queries'}
                supporting={
                  expired()
                    ? `The query log keeps ${keptFor()}. The chart still counts older queries from statistics, but their details are gone.`
                    : 'Adjust search parameters or clear the active filters.'
                }
                trailing={
                  <Show when={span()}>
                    <div class="query-log__empty-actions">
                      <Show when={expired()}>
                        <Button variant="text" onClick={openSettings}>Keep logs longer</Button>
                      </Show>
                      <Button variant="tonal" onClick={() => navigate('query-log')}>Show all</Button>
                    </div>
                  </Show>
                }
              />
            }
          >
            <For each={rows()}>
              {(row) => (
                <QueryRow
                  row={row}
                  selected={row.id === selectedId()}
                  isNew={newIds().has(row.id)}
                  onSelect={() => setSelectedId(row.id)}
                />
              )}
            </For>
          </Show>
        </div>
        </div>
      </Card>
    </div>
  );
};
