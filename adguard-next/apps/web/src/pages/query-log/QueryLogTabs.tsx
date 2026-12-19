import { Show, createSignal } from 'solid-js';
import { Tabs } from '@adguard/ui';
import { IblockLog } from './IblockLog';
import { QueryLogPage } from './QueryLogPage';
import './query-log.css';

type Source = 'dns' | 'iblock';

/** Query log: permintaan DNS dan permintaan yang diblokir iBlock. */
export const QueryLogTabs = () => {
  const [source, setSource] = createSignal<Source>('dns');

  return (
    <>
      <Tabs
        label="Log source"
        class="query-source"
        items={[
          { id: 'dns', label: 'Sluice DNS' },
          { id: 'iblock', label: 'iBlock' },
        ]}
        value={source()}
        onChange={setSource}
      />
      <Show when={source() === 'dns'} fallback={<IblockLog />}>
        <QueryLogPage />
      </Show>
    </>
  );
};
