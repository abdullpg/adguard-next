import { For, Show, createSignal } from 'solid-js';
import { Button, Card, Snackbar, Tabs, type TabItem } from '@adguard/ui';
import { formatNumber } from '../../api/format';
import { navigate } from '../../app/router';
import { useBrowserStats } from '../iblock/useBrowserStats';
import { TopList } from '../dashboard/components/TopList';
import { bytes } from './format';
import { useDomainBlock } from './useDomainBlock';

const RANGES: TabItem<string>[] = [
  { id: '1', label: 'Today' },
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
];

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const dayLabel = (ago: number) =>
  new Date(Date.now() - ago * 86400000).toLocaleDateString([], { day: 'numeric', month: 'short' });

/** Lalu lintas peramban yang dilaporkan iBlock: ringkasan, per hari, per domain, dan per peramban. */
export const BrowserTraffic = () => {
  const browser = useBrowserStats();
  const block = useDomainBlock();
  const [range, setRange] = createSignal('7');
  const [picked, setPicked] = createSignal<number | null>(null);
  const days = () => browser.dailyBytes().slice(-Number(range()));
  const requests = () => browser.dailyRequests().slice(-Number(range()));
  const blocked = () => browser.daily().slice(-Number(range()));
  const max = () => Math.max(1, ...days());
  const top = () => browser.topBytes().slice(0, 15);
  const day = () => Math.min(picked() ?? days().length - 1, days().length - 1);

  return (
    <Show
      when={sum(browser.dailyRequests()) > 0}
      fallback={
        <Card title="In your browser">
          <p class="traffic__empty">Nothing reported yet. Reload iBlock in your browser, then visit a few pages.</p>
          <Button variant="tonal" onClick={() => navigate('iblock')}>Set up iBlock</Button>
        </Card>
      }
    >
      <Card title="In your browser" hint="Measured by iBlock from the size each response declares. Responses without one count as 0, so read it as a minimum.">
        <Tabs items={RANGES} value={range()} onChange={(v) => { setRange(v); setPicked(null); }} label="Period" />
        <dl class="traffic__tiles">
          <div><dt>Downloaded</dt><dd>{bytes(sum(days()))}</dd></div>
          <div><dt>Requests</dt><dd>{formatNumber(sum(requests()))}</dd></div>
          <div><dt>Blocked by iBlock</dt><dd>{formatNumber(sum(blocked()))}</dd></div>
          <div><dt>Average per day</dt><dd>{bytes(Math.round(sum(days()) / Math.max(1, days().length)))}</dd></div>
        </dl>
        <Show when={days().length > 1}>
          <p class="traffic__hint">
            {dayLabel(days().length - 1 - day())}: {bytes(days()[day()]!)}, {formatNumber(requests()[day()]!)} requests, {formatNumber(blocked()[day()]!)} blocked
          </p>
          <div class="traffic__days" role="group" aria-label="Downloaded per day">
            <For each={days()}>
              {(v, i) => (
                <button type="button" aria-pressed={day() === i()} aria-label={`${dayLabel(days().length - 1 - i())}: ${bytes(v)}`} onClick={() => setPicked(i())}>
                  <i style={{ height: `${(v / max()) * 100}%` }} />
                </button>
              )}
            </For>
          </div>
          <div class="traffic__axis"><span>{dayLabel(days().length - 1)}</span><span>Today</span></div>
        </Show>
      </Card>

      <Card title="Largest downloads by domain" hint="Last 30 days.">
        <table class="traffic__table">
          <thead><tr><th>Domain</th><th>Size</th><th>Requests</th><th>DNS</th></tr></thead>
          <tbody>
            <For each={top()}>
              {(t) => (
                <tr>
                  <td class="traffic__domain" style={{ '--share': `${(t.bytes / Math.max(1, top()[0]!.bytes)) * 100}%` }}>{t.domain}</td>
                  <td data-label="Size">{bytes(t.bytes)}</td>
                  <td data-label="Requests">{formatNumber(t.requests)}</td>
                  <td>
                    <Show when={t.domain !== 'other' && block.ready()}>
                      <Button variant="text" onClick={() => void block.toggle(t.domain)}>{block.label(t.domain)}</Button>
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Card>

      <div class="traffic__pair">
        <TopList title="Most blocked in the browser" rows={browser.top().map(([label, value]) => ({ label, value }))} mono tone="error" icon="block" />
        <Card title="Browsers">
          <table class="traffic__table">
            <thead><tr><th>Browser</th><th>Downloaded</th><th>Blocked</th><th>Last report</th></tr></thead>
            <tbody>
              <For each={browser.clients()}>
                {(c) => (
                  <tr>
                    <td>{[c.name, c.user].filter(Boolean).join(', ') || 'Unnamed'}</td>
                    <td data-label="Downloaded">{bytes(sum(c.daily_bytes ?? []))}</td>
                    <td data-label="Blocked">{formatNumber(c.blocked)}</td>
                    <td data-label="Last report">{new Date(c.last_seen).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </Card>
      </div>
      <Show when={block.note()}>
        <Snackbar message={block.note()} />
      </Show>
    </Show>
  );
};
