import { Show, createEffect, createMemo, createResource, createSignal } from 'solid-js';
import { Banner, Button, Card, Switch, TextArea, TextField } from '@adguard/ui';
import { api, type DnsConfig } from '@adguard/api-client';
import { ConfigApplyBar } from '../../app/ConfigApplyBar';
import { diffFields } from '../../app/configApply';
import { useConfigApply } from '../../app/useConfigApply';
import './dns.css';

export const DnsPage = () => {
  const [config, { refetch }] = createResource(() => api.dnsInfo());

  const [upstreams, setUpstreams] = createSignal('');
  const [cacheOn, setCacheOn] = createSignal(true);
  const [cacheSize, setCacheSize] = createSignal('');
  const [dnssec, setDnssec] = createSignal(false);
  const [testResult, setTestResult] = createSignal<Record<string, string> | null>(null);

  const lines = (v: string) => v.split('\n').map((s) => s.trim()).filter(Boolean);

  // Isi form dari server setiap kali data baru datang (awal, setelah apply, atau Discard).
  const load = (c: DnsConfig) => {
    setUpstreams(c.upstream_dns.join('\n'));
    setCacheOn(c.cache_enabled);
    setCacheSize(String(c.cache_size));
    setDnssec(c.dnssec_enabled);
  };
  createEffect(() => {
    const c = config();
    if (c) load(c);
  });

  const snapshot = (u: string[], on: boolean, size: string, sec: boolean) => ({
    upstream_dns: u.join(', '),
    cache_enabled: on ? 'On' : 'Off',
    cache_size: size,
    dnssec_enabled: sec ? 'On' : 'Off',
  });
  const changes = createMemo(() => {
    const c = config();
    if (!c) return [];

    return diffFields(
      snapshot(c.upstream_dns, c.cache_enabled, String(c.cache_size), c.dnssec_enabled),
      snapshot(lines(upstreams()), cacheOn(), cacheSize(), dnssec()),
      { upstream_dns: 'Upstream servers', cache_enabled: 'Cache', cache_size: 'Cache size (bytes)', dnssec_enabled: 'DNSSEC' },
    );
  });

  const problems = () => {
    const out: string[] = [];
    if (lines(upstreams()).length === 0) out.push('Add at least one upstream server.');
    if (cacheOn() && !(Number(cacheSize()) > 0)) out.push('Cache size must be greater than zero.');

    return out;
  };

  const applier = useConfigApply(changes, async () => {
    await api.dnsConfigUpdate({
      upstream_dns: lines(upstreams()),
      cache_enabled: cacheOn(),
      cache_size: Number(cacheSize()) || 0,
      dnssec_enabled: dnssec(),
    } as Partial<DnsConfig>);
    await refetch();

    return 'DNS settings applied.';
  });

  const discard = () => {
    const c = config();
    if (c) load(c);
  };
  const test = async () => {
    setTestResult(null);
    try {
      setTestResult(await api.testUpstreams(upstreams().split('\n').map((s) => s.trim()).filter(Boolean)));
    } catch {
      setTestResult({ error: 'Test request failed.' });
    }
  };

  return (
    <div class="dns">
      <Show when={config.error}>
        <Banner message="Could not load DNS settings." action={{ label: 'Retry', onClick: () => void refetch() }} />
      </Show>

      <Card title="Upstream servers">
        <TextArea
          id="upstreams"
          label="One server per line"
          rows={4}
          value={upstreams()}
          onInput={(e) => {
            setUpstreams(e.currentTarget.value);
          }}
        />
        <div class="dns__row">
          <span class="dns__hint">Use [/domain/] to route a domain to a specific server.</span>
          <Button variant="tonal" icon="speed" onClick={test}>Test upstreams</Button>
        </div>
        <Show when={testResult()}>
          {(r) => (
            <ul class="dns__results">
              {Object.entries(r()).map(([server, result]) => (
                <li><span class="dns__hint">{server}</span> {result}</li>
              ))}
            </ul>
          )}
        </Show>
      </Card>

      <Card title="Cache">
        <Switch
          label="Enable cache"
          checked={cacheOn()}
          onChange={(on) => {
            setCacheOn(on);
          }}
        />
        <TextField
          id="cache-size"
          name="cache-size"
          label="Cache size (bytes)"
          inputMode="numeric"
          value={cacheSize()}
          disabled={!cacheOn()}
          onInput={(e) => {
            setCacheSize(e.currentTarget.value.replace(/\D/g, ''));
          }}
        />
      </Card>

      <Card title="Security">
        <div class="dns__toggle">
          <div class="dns__toggle-text">
            <span class="dns__toggle-label">DNSSEC</span>
            <span class="dns__hint">Reject answers that fail DNSSEC validation.</span>
          </div>
          <Switch
            label="DNSSEC"
            checked={dnssec()}
            onChange={(on) => {
              setDnssec(on);
            }}
          />
        </div>
      </Card>

      <ConfigApplyBar
        phase={applier.phase()}
        changes={changes()}
        problems={problems()}
        error={applier.error()}
        note={applier.note()}
        onApply={applier.run}
        onDiscard={discard}
      />
      <Show when={problems().length > 0 && changes().length > 0}>
        <p class="dns__hint" role="alert">{problems().join(' ')}</p>
      </Show>
    </div>
  );
};
