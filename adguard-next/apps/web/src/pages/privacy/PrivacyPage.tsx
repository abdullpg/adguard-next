import { For, Show, createSignal } from 'solid-js';
import { Button, Card, ListItem, Select, Skeleton, Snackbar, StatusPill, Switch, Tabs, type TabItem } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';
import { navigate } from '../../app/router';
import { AppScores, WeeklyReport } from './Report';
import { SiteCheck } from './SiteCheck';
import './privacy.css';

const CAPACITY = [2, 5, 10, 20, 50].map((n) => ({ value: String(n), label: `${n} clients` }));

const IBLOCK_FRESH_MS = 15 * 60_000;

const ago = (ms: number) => {
  const min = Math.floor((Date.now() - ms) / 60_000);

  return min < 1 ? 'less than a minute ago' : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`;
};

const size = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.round(b / 1e3)} KB`);

const Check = (props: { headline: string; detail: string; ok: boolean; fix?: () => void }) => (
  <ListItem
    headline={props.headline}
    supporting={props.detail}
    trailing={
      <>
        <Show when={!props.ok && props.fix}>
          <Button variant="text" onClick={() => props.fix?.()}>Open</Button>
        </Show>
        <StatusPill tone={props.ok ? 'on' : 'warning'} label={props.ok ? 'OK' : 'Check'} />
      </>
    }
  />
);

type View = 'status' | 'apps' | 'week' | 'tools';

const VIEWS: TabItem<View>[] = [
  { id: 'status', label: 'Protection status' },
  { id: 'apps', label: 'Apps' },
  { id: 'week', label: 'Weekly report' },
  { id: 'tools', label: 'Tools' },
];

export const PrivacyPage = () => {
  const [view, setView] = createSignal<View>('status');
  const [warp] = createPolledResource(() => api.warpStatus(), 5000);
  const [system] = createPolledResource(() => api.privacySystem(), 10000);
  const [excluded] = createPolledResource(() => api.warpSplitIPs(), 15000);
  const [flake, { mutate: setFlake }] = createPolledResource(() => api.snowflakeStatus(), 3000);
  const [busy, setBusy] = createSignal(false);
  const [note, setNote] = createSignal('');

  const save = async (patch: { enabled?: boolean; capacity?: number }) => {
    const current = flake();
    if (!current) return;
    setBusy(true);
    setNote('');
    try {
      setFlake(await api.snowflakeSet({ enabled: patch.enabled ?? current.enabled, capacity: patch.capacity ?? current.capacity }));
    } catch {
      setNote('Could not save the Snowflake setting.');
    } finally {
      setBusy(false);
    }
  };

  const state = () => {
    const f = flake();
    if (!f?.enabled) return { tone: 'off' as const, label: 'Off' };
    if (!f.ready) return { tone: 'warning' as const, label: 'Starting, about 1 minute' };

    return { tone: 'on' as const, label: 'Running' };
  };

  return (
    <div class="privacy">
      <Tabs class="privacy__tabs" items={VIEWS} value={view()} onChange={setView} label="Privacy view" />

      <Show when={view() === 'apps'}>
        <AppScores />
      </Show>
      <Show when={view() === 'week'}>
        <WeeklyReport />
      </Show>

      <Show when={view() === 'status'}>
      <Card title="Is everything going through Sluice?">
        <Show when={warp()}>
          <Check
            headline="WARP tunnel"
            detail={warp()!.connected ? `Websites see ${warp()!.exit_ip || 'a Cloudflare address'}.` : 'Disconnected. Websites see your own address.'}
            ok={warp()!.connected}
            fix={() => navigate('warp')}
          />
        </Show>
        <Show when={system()}>
          <Check
            headline="System DNS"
            detail={system()!.local ? `Lookups go to Sluice${system()!.adapter ? ` (internet on ${system()!.adapter})` : ''}.` : `Queries leave through ${system()!.resolvers.join(', ') || 'an unknown resolver'}.`}
            ok={system()!.local}
          />
        </Show>
        <Show when={system()}>
          <Check
            headline="DNS lock for new adapters"
            detail={system()!.locked ? 'New network connections also use Sluice.' : 'A new network connection can bypass Sluice.'}
            ok={system()!.locked}
          />
        </Show>
        <For each={system()?.browsers}>
          {(b) => (
            <Check
              headline={`${b.name} secure DNS`}
              detail={b.ok ? 'Lookups from this browser reach Sluice.' : 'This browser uses its own DNS server, so Sluice cannot see or filter its lookups. Turn off secure DNS in its privacy settings.'}
              ok={b.ok}
            />
          )}
        </For>
        <Show when={system()}>
          <Check
            headline="iBlock reports"
            detail={system()!.iblock_seen ? `Last report ${ago(system()!.iblock_seen)}.` : 'No report since Sluice started. Open a page in a browser with iBlock, or ignore this if you do not use it.'}
            ok={Date.now() - system()!.iblock_seen < IBLOCK_FRESH_MS}
            fix={() => navigate('statistics')}
          />
        </Show>
        <Show when={excluded()}>
          <Check
            headline="Addresses excluded from WARP"
            detail={excluded()!.hosts.length === 0 ? 'None.' : `${excluded()!.hosts.length} addresses see your own IP.`}
            ok={excluded()!.hosts.length === 0}
            fix={() => navigate('warp')}
          />
        </Show>
      </Card>
      </Show>

      <Show when={view() === 'tools'}>
      <SiteCheck />

      <Card title="Snowflake proxy">
        <Show when={flake()} fallback={<Skeleton label="Snowflake status" lines={3} />}>
          {(f) => (
            <>
              <ListItem
                headline="Help people reach Tor"
                supporting="Relays encrypted traffic for censored users to a Tor bridge. It never acts as a Tor exit. Uses your bandwidth while Sluice runs."
                trailing={
                  <>
                    <StatusPill tone={state().tone} label={state().label} />
                    <Switch label="Run the Snowflake proxy" checked={f().enabled} disabled={busy()} onChange={(on) => void save({ enabled: on })} />
                  </>
                }
              />
              <Select id="snowflake-capacity" label="Maximum clients at once" value={String(f().capacity)} options={CAPACITY} disabled={busy()} onChange={(v) => void save({ capacity: Number(v) })} />
              <div class="privacy__stats">
                <div><span>Connected now</span><strong>{f().active}</strong></div>
                <div><span>Served</span><strong>{f().served}</strong></div>
                <div><span>Failed</span><strong>{f().failed}</strong></div>
                <div><span>Received</span><strong>{size(f().down_bytes)}</strong></div>
                <div><span>Sent</span><strong>{size(f().up_bytes)}</strong></div>
              </div>
              <p class="privacy__hint">
                Counted since Sluice started; traffic totals update every minute.
                <Show when={f().nat_type}> NAT type: {f().nat_type}. A strict or restricted NAT, common behind WARP, means many connections fail. That is expected and does not affect your browsing.</Show>
              </p>
            </>
          )}
        </Show>
      </Card>
      </Show>

      <Show when={note()}>
        <Snackbar message={note()} />
      </Show>
    </div>
  );
};
