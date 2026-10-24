import { Index, Show } from 'solid-js';
import { Card, ListItem } from '@adguard/ui';
import { secondsAsMs } from '../../../api/format';

type Row = { label: string; value: number };

export const UpstreamCard = (props: { rows: Row[] }) => (
  <Card title="Upstream response time">
    <Show when={props.rows.length > 0} fallback={<p class="chart__empty">No upstream responses yet.</p>}>
      <div>
        <Index each={props.rows}>{(u) => <ListItem headline={u().label} trailing={<span class="ms">{secondsAsMs(u().value)}</span>} />}</Index>
      </div>
    </Show>
  </Card>
);
