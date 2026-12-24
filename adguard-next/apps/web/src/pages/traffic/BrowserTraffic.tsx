import { For, Show, createSignal } from 'solid-js';
import { api } from '@adguard/api-client';
import { Button, Card, Snackbar, Tabs, type TabItem } from '@adguard/ui';
import { createPolledResource } from '../../app/poll';
import { useBrowserStats } from '../iblock/useBrowserStats';
import { formatNumber } from '../../api/format';
import { bytes } from './TrafficPage';

const RANGES: TabItem<string>[] = [
  { id: '1', label: 'Today' },
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
];

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const dayLabel = (ago: number) =>
  new Date(Date.now() - ago * 86400000).toLocaleDateString([], { day: 'numeric', month: 'short' });

/** Unduhan peramban yang dilaporkan iBlock: per hari dan per domain. */
export const BrowserTraffic = () => {
  const browser = useBrowserStats();
  const [range, setRange] = createSignal('7');
  const days = () => browser.dailyBytes().slice(-Number(range()));
  const requests = () => sum(browser.dailyRequests().slice(-Number(range())));
  const max = () => Math.max(1, ...days());
  const top = () => browser.topBytes().slice(0, 10);

  // Blokir lewat aturan DNS milik pengguna, jadi berlaku untuk semua perangkat.
  const [filtering, { mutate: setFiltering }] = createPolledResource(() => api.filteringStatus(), 30000);
  const [armed, setArmed] = createSignal('');
  const [note, setNote] = createSignal('');
  const rule = (domain: string) => `||${domain}^`;
  const isBlocked = (domain: string) => !!filtering()?.user_rules?.includes(rule(domain));

  const toggle = async (domain: string) => {
    const blocked = isBlocked(domain);
    // Memblokir butuh klik kedua; membuka blokir tidak.
    if (!blocked && armed() !== domain) {
      setArmed(domain);
      setTimeout(() => setArmed((a) => (a === domain ? '' : a)), 4000);

      return;
    }
    setArmed('');
    setNote('');
    try {
      // Dibaca ulang dulu, supaya aturan yang baru ditambah di tempat lain tidak tertimpa.
      const current = await api.filteringStatus();
      const rules = (current.user_rules ?? []).filter((r) => r !== rule(domain));
      await api.filteringSetRules(blocked ? rules : [...rules, rule(domain)]);
      setFiltering(await api.filteringStatus());
      setNote(blocked ? `${domain} is allowed again.` : `${domain} is blocked for every device that uses Sluice.`);
    } catch {
      setNote(`Could not change the rule for ${domain}.`);
    }
  };

  return (
    <Card title="In your browser" hint="Measured by iBlock from the size each response declares. Responses without one count as 0, so read it as a minimum.">
      <Show when={sum(browser.dailyRequests()) > 0} fallback={<p class="traffic__empty">Nothing reported yet. Reload iBlock in your browser, then visit a few pages.</p>}>
        <Tabs items={RANGES} value={range()} onChange={setRange} label="Period" />
        <p class="traffic__total"><strong>{bytes(sum(days()))}</strong> in {formatNumber(requests())} requests</p>
        <Show when={days().length > 1}>
          <div class="traffic__days" role="img" aria-label={`Downloaded per day, ${days().map((v, i) => `${dayLabel(days().length - 1 - i)} ${bytes(v)}`).join(', ')}`}>
            <For each={days()}>
              {(v, i) => <span title={`${dayLabel(days().length - 1 - i())}: ${bytes(v)}`}><i style={{ height: `${(v / max()) * 100}%` }} /></span>}
            </For>
          </div>
          <div class="traffic__axis"><span>{dayLabel(days().length - 1)}</span><span>Today</span></div>
        </Show>
        <table class="traffic__table">
          <thead><tr><th>Domain, last 30 days</th><th>Size</th><th>Requests</th><th>DNS</th></tr></thead>
          <tbody>
            <For each={top()}>
              {(t) => (
                <tr>
                  <td class="traffic__domain" style={{ '--share': `${(t.bytes / Math.max(1, top()[0]!.bytes)) * 100}%` }}>{t.domain}</td>
                  <td>{bytes(t.bytes)}</td>
                  <td>{formatNumber(t.requests)}</td>
                  <td>
                    <Show when={t.domain !== 'other' && filtering()}>
                      <Button variant="text" onClick={() => void toggle(t.domain)}>
                        {isBlocked(t.domain) ? 'Unblock' : armed() === t.domain ? 'Click again' : 'Block'}
                      </Button>
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Show>
      <Show when={note()}>
        <Snackbar message={note()} />
      </Show>
    </Card>
  );
};
