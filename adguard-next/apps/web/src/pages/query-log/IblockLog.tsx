import { For, Show, createMemo, createSignal } from 'solid-js';
import { Card, TextField } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';

/** Permintaan yang diblokir ekstensi iBlock, beserta aturan yang memblokirnya. */
export const IblockLog = () => {
  const [events] = createPolledResource(() => api.iblockLog(), 5000);
  const [search, setSearch] = createSignal('');
  const rows = createMemo(() => {
    const q = search().trim().toLowerCase();

    return (events() ?? []).filter((e) => !q || `${e.host} ${e.site} ${e.type} ${e.rule} ${e.list}`.toLowerCase().includes(q));
  });

  return (
    <Card title={`Blocked in the browser (${rows().length.toLocaleString()})`}>
      <TextField id="iblock-log-search" label="Search domain, site, rule or list" value={search()} onInput={setSearch} />
      <Show when={rows().length > 0} fallback={<p class="iblock-log__empty">Nothing recorded. Blocks appear a few seconds after iBlock makes them.</p>}>
        <div class="iblock-log__scroll">
          <table class="iblock-log">
            <thead>
              <tr>
                <th>Time</th>
                <th>Blocked</th>
                <th>Type</th>
                <th>On site</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              <For each={rows().slice(0, 200)}>
                {(e) => (
                  <tr>
                    <td>{new Date(e.time).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td>
                    <td class="iblock-log__mono">{e.host}</td>
                    <td>{e.type}</td>
                    <td>{e.site}</td>
                    <td>
                      <code>{e.rule || '—'}</code>
                      <span>{e.list}</span>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>
      </Show>
    </Card>
  );
};
