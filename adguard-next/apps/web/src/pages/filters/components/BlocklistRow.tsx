import { Show, createSignal } from 'solid-js';
import { Button, ListItem, Switch } from '@adguard/ui';
import type { Filter } from '@adguard/api-client';

type Props = {
  filter: Filter;
  onToggle: (filter: Filter, enabled: boolean) => void;
  onRemove: (filter: Filter) => void;
};

/** Satu daftar filter. Hapus memerlukan konfirmasi kedua agar tidak terpencet. */
export const BlocklistRow = (props: Props) => {
  const [confirming, setConfirming] = createSignal(false);

  return (
    <ListItem
      headline={props.filter.name}
      supporting={`${props.filter.rules_count.toLocaleString()} rules · ${props.filter.url}`}
      trailing={
        <>
          <Show
            when={confirming()}
            fallback={<Button variant="text" onClick={() => setConfirming(true)}>Remove</Button>}
          >
            <Button variant="text" onClick={() => setConfirming(false)}>Cancel</Button>
            <Button variant="danger" onClick={() => props.onRemove(props.filter)}>Confirm remove</Button>
          </Show>
          <Switch
            label={`Enable ${props.filter.name}`}
            checked={props.filter.enabled}
            onChange={(next) => props.onToggle(props.filter, next)}
          />
        </>
      }
    />
  );
};
