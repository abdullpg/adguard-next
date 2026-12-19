import { Show, createSignal } from 'solid-js';
import { Button, Card, ListItem, Snackbar, StatusPill, TextField } from '@adguard/ui';
import { api, type CheckHostResponse, type SiteCheckResult, type WarpStatus } from '@adguard/api-client';
import { verdict } from './verdict';

/** "Situs ini diblokir di mana?": filter Sluice, DNS, blok operator, atau situsnya sendiri. */
export const SiteCheck = () => {
  const [domain, setDomain] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [note, setNote] = createSignal('');
  const [result, setResult] = createSignal<{ host: string; filter: CheckHostResponse; site: SiteCheckResult; warp: WarpStatus | null }>();

  const run = async (e?: Event) => {
    e?.preventDefault();
    const host = domain().trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
    if (!host || busy()) return;
    setBusy(true);
    setNote('');
    try {
      const [filter, site, warp] = await Promise.all([api.checkHost(host), api.siteCheck(host), api.warpStatus().catch(() => null)]);
      setResult({ host, filter, site, warp });
    } catch {
      setNote('Could not check this site. Enter a domain such as example.org.');
    } finally {
      setBusy(false);
    }
  };

  const bypass = async (host: string) => {
    try {
      await api.warpSplitHostAdd(host);
      await run();
    } catch {
      setNote('Could not change the WARP exclusions.');
    }
  };

  return (
    <Card title="Check a site">
      <form class="privacy__check" onSubmit={(e) => void run(e)}>
        <TextField id="site-check" label="Domain" value={domain()} onInput={setDomain} />
        <Button variant="filled" disabled={busy()} onClick={() => void run()}>
          {busy() ? 'Checking…' : 'Check'}
        </Button>
      </form>
      <Show when={result()}>
        {(r) => {
          const v = () => verdict(r().filter, r().site, !!r().warp?.connected);

          return (
            <>
              <ListItem headline={v().title} supporting={v().detail} trailing={<StatusPill tone={v().ok ? 'on' : 'warning'} label={v().ok ? 'Opens' : 'Blocked'} />} />
              <p class="privacy__hint">
                {r().site.addresses.length > 0 ? `Resolves to ${r().site.addresses.slice(0, 3).join(', ')}.` : 'No address found.'}
                {r().site.status ? ` HTTP ${r().site.status}.` : ''} Tested with WARP {r().warp?.connected ? 'on' : 'off'}.
              </p>
              <Show when={v().action === 'bypass' && !!r().warp?.installed}>
                <Button variant="outlined" onClick={() => void bypass(r().host)}>Open this site without WARP</Button>
              </Show>
            </>
          );
        }}
      </Show>
      <Show when={note()}>
        <Snackbar message={note()} />
      </Show>
    </Card>
  );
};
