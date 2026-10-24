import { For, Show, createMemo, createSignal } from 'solid-js';
import { Button, Card, Icon, ProgressBar, TextField } from '@adguard/ui';
import { topDetail } from '../../app/topDetail';
import { navigate } from '../../app/router';
import './top.css';

/** Baris per halaman. Cukup banyak untuk dipindai, tapi tidak membebani layar. */
const PAGE_SIZE = 25;

/** Daftar lengkap dengan pencarian dan paginasi. Data datang dari halaman dashboard. */
export const TopPage = () => {
  const [query, setQuery] = createSignal('');
  const [page, setPage] = createSignal(0);

  const filtered = createMemo(() => {
    const d = topDetail();
    if (!d) return [];
    const q = query().trim().toLowerCase();
    return q ? d.rows.filter((r) => r.label.toLowerCase().includes(q)) : d.rows;
  });

  const pageCount = () => Math.max(1, Math.ceil(filtered().length / PAGE_SIZE));
  const pageRows = createMemo(() => filtered().slice(page() * PAGE_SIZE, (page() + 1) * PAGE_SIZE));
  const max = () => Math.max(1, ...filtered().map((r) => r.value));

  // Kembali ke halaman pertama setiap kali pencarian berubah.
  const onSearch = (value: string) => {
    setQuery(value);
    setPage(0);
  };

  return (
    <div class="top-page">
      <Show when={topDetail()} fallback={<Card title="Nothing to show"><p class="top-page__empty">Open a list from the dashboard first.</p><Button variant="tonal" onClick={() => navigate('dashboard')}>Back to dashboard</Button></Card>}>
        {(d) => (
          <Card title={d().title}>
            <div class="top-page__bar">
              <Button variant="text" icon="arrow_back" onClick={() => navigate('dashboard')}>Back</Button>
              <TextField label="Search" leadingIcon="search" value={query()} onInput={(e) => onSearch(e.currentTarget.value)} />
              <span class="top-page__count">{filtered().length.toLocaleString()} results</span>
            </div>

            <Show when={pageRows().length > 0} fallback={<p class="top-page__empty">No match for “{query()}”.</p>}>
              <ul class="top-page__list">
                <For each={pageRows()}>
                  {(row, i) => (
                    <li class="top-page__item" style={{ '--i': i() }}>
                      <div class="top-page__head">
                        <span class={d().mono ? 'top-page__label top-page__label--mono' : 'top-page__label'}>{row.label}</span>
                        <span class="top-page__value">{row.value.toLocaleString()}</span>
                      </div>
                      <ProgressBar value={row.value / max()} tone={d().tone} label={`${row.label}: ${row.value}`} />
                    </li>
                  )}
                </For>
              </ul>
            </Show>

            <nav class="top-page__pager" aria-label="Pages">
              <Button variant="outlined" icon="chevron_left" disabled={page() === 0} onClick={() => setPage(page() - 1)}>
                Previous
              </Button>
              <span class="top-page__pos">
                <Icon name="layers" size={18} /> Page {page() + 1} of {pageCount()}
              </span>
              <Button
                variant="outlined"
                disabled={page() + 1 >= pageCount()}
                onClick={() => setPage(page() + 1)}
              >
                Next
              </Button>
            </nav>
          </Card>
        )}
      </Show>
    </div>
  );
};
