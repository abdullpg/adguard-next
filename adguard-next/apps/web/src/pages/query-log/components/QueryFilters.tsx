import { For, createSignal } from 'solid-js';
import { Chip, TextField } from '@adguard/ui';
import type { QueryStatus } from '../model';
import './QueryFilters.css';

export type StatusFilter = 'all' | QueryStatus;

const OPTIONS: { id: StatusFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'blocked', label: 'Blocked' },
  { id: 'allowed', label: 'Allowed' },
  { id: 'cached', label: 'Cached' },
];

type Props = {
  onSearch: (query: string) => void;
  status: StatusFilter;
  onStatus: (status: StatusFilter) => void;
};

export const QueryFilters = (props: Props) => {
  const [query, setQuery] = createSignal('');

  return (
    <div class="query-filters">
      <TextField
        id="query-search"
        name="search"
        label="Search domain or client"
        placeholder="Search domain or client"
        leadingIcon="search"
        value={query()}
        onInput={(e) => {
          setQuery(e.currentTarget.value);
          props.onSearch(e.currentTarget.value);
        }}
      />
      <div class="query-filters__chips" role="group" aria-label="Filter by status">
        <For each={OPTIONS}>
          {(option) => (
            <Chip selected={props.status === option.id} onClick={() => props.onStatus(option.id)}>
              {option.label}
            </Chip>
          )}
        </For>
      </div>
    </div>
  );
};
