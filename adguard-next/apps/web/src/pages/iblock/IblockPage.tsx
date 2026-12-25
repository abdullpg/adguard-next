import { For, Show, createSignal } from 'solid-js';
import { Button, Card, ListItem, Select, Snackbar, StatusPill, Tabs, type TabItem } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { formatNumber } from '../../api/format';
import { createPolledResource } from '../../app/poll';
import { navigate } from '../../app/router';
import { QueriesChart } from '../dashboard/components/QueriesChart';
import { useDomainBlock } from '../traffic/useDomainBlock';
import { useBrowserStats } from './useBrowserStats';
import { byCompany } from './companies';
import '../privacy/privacy.css';

type View = 'overview' | 'browsers' | 'setup';

const VIEWS: TabItem<View>[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'browsers', label: 'Browsers' },
  { id: 'setup', label: 'Setup' },
];

const RANGES: TabItem<'days' | 'hours'>[] = [
  { id: 'days', label: '30 days' },
  { id: 'hours', label: '24 hours' },
];

export const IblockPage = () => {
  const browser = useBrowserStats();
  const block = useDomainBlock();
  const [view, setView] = createSignal<View>('overview');
  const [note, setNote] = createSignal('');
  const [range, setRange] = createSignal<'days' | 'hours'>('days');
  const [armed, setArmed] = createSignal(false);
  const [events] = createPolledResource(() => api.iblockLog(), 15000);
  const [config, { mutate: setConfig }] = createPolledResource(() => api.iblockConfig(), 60000);
  const companies = () => byCompany((events() ?? []).map((e) => e.host));
  const sites = () => {
    const count = new Map<string, number>();
    for (const e of events() ?? []) if (e.site) count.set(e.site, (count.get(e.site) ?? 0) + 1);

    return [...count].sort((a, b) => b[1] - a[1]).slice(0, 10);
  };

  const keep = async (days: number) => {
    try {
      setConfig(await api.iblockConfigSet(days));
    } catch {
      setNote('Could not save how long to keep the history.');
    }
  };
  const clearBrowser = async () => {
    // Menghapus riwayat butuh klik kedua.
    if (!armed()) {
      setArmed(true);
      setTimeout(() => setArmed(false), 4000);

      return;
    }
    setArmed(false);
    try {
      browser.mutate(await api.iblockClear());
    } catch {
      setNote('Could not clear the browser reports.');
    }
  };

  return (
    <div class="privacy">
      <Tabs class="privacy__tabs" label="iBlock view" items={VIEWS} value={view()} onChange={setView} />

      <Show when={view() === 'overview'}>
        <div class="privacy__stats">
          <div><span>Blocked since install</span><strong>{formatNumber(browser.blocked())}</strong></div>
          <div><span>Blocked, last 24 hours</span><strong>{formatNumber(browser.hourly().reduce((a, b) => a + b, 0))}</strong></div>
          <div><span>Sites with blocks</span><strong>{formatNumber(new Set((events() ?? []).map((e) => e.site)).size)}</strong></div>
          <div><span>Browsers reporting</span><strong>{formatNumber(browser.clients()?.length ?? 0)}</strong></div>
        </div>

        <Tabs label="Time range" items={RANGES} value={range()} onChange={setRange} />
        <QueriesChart
          title={range() === 'days' ? 'Blocked in the browser, 30 days' : 'Blocked in the browser, 24 hours'}
          single="Blocked by iBlock"
          total={range() === 'days' ? browser.daily() : browser.hourly()}
          blocked={[]}
          unit={range()}
          average={`Since install: ${formatNumber(browser.blocked())}`}
        />

        <Card title="Most blocked domains" hint="Block one in DNS to cover every device, not only this browser." action={<Button variant="text" onClick={() => navigate('query-log')}>Open the log</Button>}>
          <Show when={browser.top().length > 0} fallback={<p class="privacy__hint">Nothing recorded yet.</p>}>
            <ul class="privacy__domains">
              <For each={browser.top().slice(0, 10)}>
                {([domain, count]) => (
                  <li class="privacy__check">
                    <span>{domain}</span>
                    <span>{count.toLocaleString()}</span>
                    <Show when={block.ready()}>
                      <Button variant="text" onClick={() => void block.toggle(domain)}>{block.label(domain)}</Button>
                    </Show>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </Card>

        <Card title="Sites that trigger the most blocks">
          <Show when={sites().length > 0} fallback={<p class="privacy__hint">Nothing recorded yet.</p>}>
            <ul class="privacy__domains">
              <For each={sites()}>{([name, count]) => <li><span>{name}</span><span>{count.toLocaleString()}</span></li>}</For>
            </ul>
          </Show>
        </Card>

        <Card title="By company">
          <Show when={companies().length > 0} fallback={<p class="privacy__hint">Nothing recorded yet.</p>}>
            <ul class="privacy__domains">
              <For each={companies()}>{([name, count]) => <li><span>{name}</span><span>{count.toLocaleString()}</span></li>}</For>
            </ul>
            <p class="privacy__hint">From the latest {(events()?.length ?? 0).toLocaleString()} blocked requests. Only well-known companies are named.</p>
          </Show>
        </Card>
      </Show>

      <Show when={view() === 'browsers'}>
        <Card title="Browsers">
          <Show when={(browser.clients()?.length ?? 0) > 0} fallback={<p class="privacy__hint">No browser has reported yet.</p>}>
            <For each={browser.clients()}>
              {(c) => (
                <ListItem
                  headline={`${c.name} · ${c.blocked.toLocaleString()} blocked`}
                  supporting={`${c.user ? `User ${c.user}. ` : ''}Last report ${new Date(c.last_seen).toLocaleString()}.`}
                  trailing={<StatusPill tone={Date.now() - new Date(c.last_seen).getTime() < 900_000 ? 'on' : 'off'} label={Date.now() - new Date(c.last_seen).getTime() < 900_000 ? 'Active' : 'Quiet'} />}
                />
              )}
            </For>
          </Show>
        </Card>
      </Show>

      <Show when={view() === 'setup'}>
        <Card title="iBlock for Brave">
          <ListItem
            headline="iBlock 1.4.0, based on uBlock Origin 1.78.2"
            supporting="Reports what it blocks, and why, to Sluice on this machine. It does not update by itself."
            trailing={<a class="privacy__download" href="/control/iblock/extension.zip" download="iblock.zip">Download</a>}
          />
          <ol class="privacy__steps">
            <li>Unzip the download into a folder you will keep. Do not share it: it holds your report token.</li>
            <li>Open brave://extensions and turn on Developer mode.</li>
            <li>Choose Load unpacked and pick that folder.</li>
            <li>Turn off the other uBlock Origin so pages are not filtered twice.</li>
          </ol>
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
          <div>
            <Button variant="outlined" icon="delete" onClick={() => void clearBrowser()}>{armed() ? 'Click again to delete all reports' : 'Clear browser reports'}</Button>
          </div>
        </Card>
      </Show>

      <Show when={note() || block.note()}>
        <Snackbar message={note() || block.note()} />
      </Show>
    </div>
  );
};
