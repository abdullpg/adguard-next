import { For, Show, createSignal } from 'solid-js';
import { Button, Card, ListItem, Select, Snackbar, StatusPill, Tabs } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { formatNumber } from '../../api/format';
import { QueriesChart } from '../dashboard/components/QueriesChart';
import { useBrowserStats } from './useBrowserStats';
import { byCompany } from './companies';
import { createPolledResource } from '../../app/poll';
import '../privacy/privacy.css';

export const IblockPage = () => {
  const browser = useBrowserStats();
  const [note, setNote] = createSignal('');
  const [range, setRange] = createSignal<'days' | 'hours'>('days');
  const [events] = createPolledResource(() => api.iblockLog(), 15000);
  const [config, { mutate: setConfig }] = createPolledResource(() => api.iblockConfig(), 60000);
  const companies = () => byCompany((events() ?? []).map((e) => e.host));
  const keep = async (days: number) => {
    try {
      setConfig(await api.iblockConfigSet(days));
    } catch {
      setNote('Could not save how long to keep the history.');
    }
  };
  const clearBrowser = async () => {
    try {
      browser.mutate(await api.iblockClear());
    } catch {
      setNote('Could not clear the browser reports.');
    }
  };

  return (
    <div class="privacy">
      <Tabs
        label="Time range"
        items={[
          { id: 'days', label: '30 days' },
          { id: 'hours', label: '24 hours' },
        ]}
        value={range()}
        onChange={setRange}
      />
      <QueriesChart
        title={range() === 'days' ? 'Blocked in the browser, 30 days' : 'Blocked in the browser, 24 hours'}
        single="Blocked by iBlock"
        total={range() === 'days' ? browser.daily() : browser.hourly()}
        blocked={[]}
        unit={range()}
        average={`Since install: ${formatNumber(browser.blocked())}`}
      />

      <Card title="By company">
        <Show when={companies().length > 0} fallback={<p class="privacy__hint">Nothing recorded yet.</p>}>
          <ul class="privacy__domains">
            <For each={companies()}>{([name, count]) => <li><span>{name}</span><span>{count.toLocaleString()}</span></li>}</For>
          </ul>
          <p class="privacy__hint">From the latest {(events()?.length ?? 0).toLocaleString()} blocked requests. Only well-known companies are named.</p>
        </Show>
      </Card>

      <Card title="History">
        <Select
          id="iblock-keep"
          label="Keep which domains were blocked, on which site, and why"
          value={String(config()?.days ?? 30)}
          options={[
            { value: '1', label: '24 hours' },
            { value: '7', label: '7 days' },
            { value: '30', label: '30 days' },
          ]}
          onChange={(v) => void keep(Number(v))}
        />
      </Card>

      <Card title="Blocked in the browser">
        <Show when={browser.blocked() > 0} fallback={<p class="privacy__hint">Nothing reported yet. Reports arrive a few seconds after iBlock blocks something.</p>}>
          <For each={browser.clients()?.filter((c) => c.blocked > 0)}>
            {(c) => (
              <>
                <ListItem
                  headline={`${c.name} · ${c.blocked.toLocaleString()} blocked`}
                  supporting={`${c.user ? `User ${c.user}. ` : ''}Last report ${new Date(c.last_seen).toLocaleString()}.`}
                  trailing={<StatusPill tone="allowed" label="iBlock" />}
                />
                <ul class="privacy__domains">
                  <For each={c.top}>{(d) => <li><span>{d.domain}</span><span>{d.count.toLocaleString()}</span></li>}</For>
                </ul>
              </>
            )}
          </For>
          <Button variant="outlined" icon="delete" onClick={() => void clearBrowser()}>Clear browser reports</Button>
        </Show>
      </Card>

      <Card title="iBlock for Brave">
        <ListItem
          headline="iBlock 1.4.0, based on uBlock Origin 1.78.2"
          supporting="Reports what it blocks, and why, to Sluice on this machine. It does not update by itself."
          trailing={<a class="privacy__download" href="/control/iblock/extension.zip" download="iblock.zip">Download</a>}
        />
        <details open={browser.blocked() === 0}>
        <summary>How to install</summary>
        <ol class="privacy__steps">
          <li>Unzip the download into a folder you will keep. Do not share it: it holds your report token.</li>
          <li>Open brave://extensions and turn on Developer mode.</li>
          <li>Choose Load unpacked and pick that folder.</li>
          <li>Turn off the other uBlock Origin so pages are not filtered twice.</li>
        </ol>
        </details>
      </Card>

      <Show when={note()}>
        <Snackbar message={note()} />
      </Show>
    </div>
  );
};
