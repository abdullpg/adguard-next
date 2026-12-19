import { For, Show, createSignal } from 'solid-js';
import { Button, Card, ListItem, Snackbar, StatusPill } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { formatNumber } from '../../api/format';
import { QueriesChart } from '../dashboard/components/QueriesChart';
import { useBrowserStats } from './useBrowserStats';
import '../privacy/privacy.css';

export const IblockPage = () => {
  const browser = useBrowserStats();
  const [note, setNote] = createSignal('');
  const clearBrowser = async () => {
    try {
      browser.mutate(await api.iblockClear());
    } catch {
      setNote('Could not clear the browser reports.');
    }
  };

  return (
    <div class="privacy">
      <QueriesChart
        title="Blocked in the browser, 24 hours"
        single="Blocked by iBlock"
        total={browser.hourly()}
        blocked={[]}
        unit="hours"
        average={`Since install: ${formatNumber(browser.blocked())}`}
      />

      <Card title="Blocked in the browser">
        <Show when={(browser.clients()?.length ?? 0) > 0} fallback={<p class="privacy__hint">Nothing reported yet. Reports arrive a few seconds after iBlock blocks something.</p>}>
          <For each={browser.clients()}>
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
          headline="iBlock 1.1.0, based on uBlock Origin 1.77.4"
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

      <Show when={note()}>
        <Snackbar message={note()} />
      </Show>
    </div>
  );
};
