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
  const [parallel, setParallel] = createSignal(false);
  const [cacheOn, setCacheOn] = createSignal(true);
  const [cacheSize, setCacheSize] = createSignal('');
  const [fallback, setFallback] = createSignal('');
  const [optimistic, setOptimistic] = createSignal(false);
  const [ttlMin, setTtlMin] = createSignal('0');
  const [ttlMax, setTtlMax] = createSignal('0');
  const [ecs, setEcs] = createSignal(false);
  const [noV6, setNoV6] = createSignal(false);
  const [dnssec, setDnssec] = createSignal(false);
  const [testResult, setTestResult] = createSignal<Record<string, string> | null>(null);

  const lines = (v: string) => v.split('\n').map((s) => s.trim()).filter(Boolean);

  // Isi form dari server setiap kali data baru datang (awal, setelah apply, atau Discard).
  const load = (c: DnsConfig) => {
    setUpstreams(c.upstream_dns.join('\n'));
    setParallel(c.upstream_mode === 'parallel');
    setCacheOn(c.cache_enabled);
    setCacheSize(String(c.cache_size));
    setDnssec(c.dnssec_enabled);
    setEcs(!!c.edns_cs_enabled);
    setNoV6(!!c.disable_ipv6);
    setFallback((c.fallback_dns ?? []).join('\n'));
    setOptimistic(!!c.cache_optimistic);
    setTtlMin(String(c.cache_ttl_min ?? 0));
    setTtlMax(String(c.cache_ttl_max ?? 0));
  };
  createEffect(() => {
    const c = config();
    if (c) load(c);
  });

  // Mematikan switch tidak boleh menimpa mode lain (mis. fastest_addr) yang diset dari luar panel.
  const mode = (c: DnsConfig) => {
    if (parallel()) return 'parallel';

    return c.upstream_mode === 'parallel' ? 'load_balance' : c.upstream_mode;
  };

  const snapshot = (c: DnsConfig) => ({
    upstream_dns: c.upstream_dns.join(', '),
    upstream_mode: c.upstream_mode === 'parallel' ? 'On' : 'Off',
    fallback_dns: (c.fallback_dns ?? []).join(', '),
    cache_enabled: c.cache_enabled ? 'On' : 'Off',
    cache_size: String(c.cache_size),
    cache_optimistic: c.cache_optimistic ? 'On' : 'Off',
    cache_ttl_min: String(c.cache_ttl_min ?? 0),
    cache_ttl_max: String(c.cache_ttl_max ?? 0),
    dnssec_enabled: c.dnssec_enabled ? 'On' : 'Off',
    edns_cs_enabled: c.edns_cs_enabled ? 'On' : 'Off',
    disable_ipv6: c.disable_ipv6 ? 'On' : 'Off',
  });
  const form = (c: DnsConfig): DnsConfig => ({
    ...c,
    upstream_dns: lines(upstreams()),
    upstream_mode: mode(c),
    fallback_dns: lines(fallback()),
    cache_enabled: cacheOn(),
    cache_size: Number(cacheSize()) || 0,
    cache_optimistic: optimistic(),
    cache_ttl_min: Number(ttlMin()) || 0,
    cache_ttl_max: Number(ttlMax()) || 0,
    dnssec_enabled: dnssec(),
    edns_cs_enabled: ecs(),
    disable_ipv6: noV6(),
  });
  const changes = createMemo(() => {
    const c = config();
    if (!c) return [];

    return diffFields(snapshot(c), snapshot(form(c)), {
      upstream_dns: 'Upstream servers',
      upstream_mode: 'Parallel requests',
      fallback_dns: 'Fallback servers',
      cache_enabled: 'Cache',
      cache_size: 'Cache size (bytes)',
      cache_optimistic: 'Optimistic cache',
      cache_ttl_min: 'Minimum TTL (seconds)',
      cache_ttl_max: 'Maximum TTL (seconds)',
      dnssec_enabled: 'DNSSEC',
      edns_cs_enabled: 'Send client subnet',
      disable_ipv6: 'Disable IPv6 answers',
    });
  });

  const problems = () => {
    const out: string[] = [];
    if (lines(upstreams()).length === 0) out.push('Add at least one upstream server.');
    if (cacheOn() && !(Number(cacheSize()) > 0)) out.push('Cache size must be greater than zero.');
    if (Number(ttlMax()) > 0 && Number(ttlMin()) > Number(ttlMax())) out.push('Minimum TTL cannot exceed maximum TTL.');

    return out;
  };

  const applier = useConfigApply(changes, async () => {
    const c = config();
    if (!c) throw new Error('DNS settings not loaded.');
    const { upstream_dns, upstream_mode, fallback_dns, cache_enabled, cache_size, cache_optimistic, cache_ttl_min, cache_ttl_max, dnssec_enabled, edns_cs_enabled, disable_ipv6 } = form(c);
    await api.dnsConfigUpdate({ upstream_dns, upstream_mode, fallback_dns, cache_enabled, cache_size, cache_optimistic, cache_ttl_min, cache_ttl_max, dnssec_enabled, edns_cs_enabled, disable_ipv6 });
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
        <div class="dns__toggle">
          <div class="dns__toggle-text">
            <span class="dns__toggle-label">Parallel requests</span>
            <span class="dns__hint">Ask all upstreams at once and use the fastest answer. Every server sees every query.</span>
          </div>
          <Switch
            label="Parallel requests"
            checked={parallel()}
            onChange={(on) => {
              setParallel(on);
            }}
          />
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

      <Card title="Fallback servers">
        <TextArea
          id="fallbacks"
          label="One server per line"
          rows={2}
          value={fallback()}
          onInput={(e) => {
            setFallback(e.currentTarget.value);
          }}
        />
        <span class="dns__hint">Used only when every upstream server fails.</span>
      </Card>

      <Card title="Cache">
        <div class="dns__toggle">
          <span class="dns__toggle-label">Enable cache</span>
          <Switch
          label="Enable cache"
          checked={cacheOn()}
          onChange={(on) => {
            setCacheOn(on);
          }}
        />
        </div>
        <div class="dns__grid">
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
        <TextField
          id="ttl-min"
          name="ttl-min"
          label="Minimum TTL (seconds, 0 = off)"
          inputMode="numeric"
          value={ttlMin()}
          disabled={!cacheOn()}
          onInput={(e) => {
            setTtlMin(e.currentTarget.value.replace(/\D/g, ''));
          }}
        />
        <TextField
          id="ttl-max"
          name="ttl-max"
          label="Maximum TTL (seconds, 0 = off)"
          inputMode="numeric"
          value={ttlMax()}
          disabled={!cacheOn()}
          onInput={(e) => {
            setTtlMax(e.currentTarget.value.replace(/\D/g, ''));
          }}
        />
        </div>
        <div class="dns__toggle">
          <div class="dns__toggle-text">
            <span class="dns__toggle-label">Optimistic cache</span>
            <span class="dns__hint">Answer from expired entries while refreshing them in the background.</span>
          </div>
          <Switch
            label="Optimistic cache"
            checked={optimistic()}
            disabled={!cacheOn()}
            onChange={(on) => {
              setOptimistic(on);
            }}
          />
        </div>
      </Card>

      <Card title="Security and privacy">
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
        <div class="dns__toggle">
          <div class="dns__toggle-text">
            <span class="dns__toggle-label">Send client subnet</span>
            <span class="dns__hint">Keep off for privacy. When on, part of your address is sent to upstream servers.</span>
          </div>
          <Switch
            label="Send client subnet"
            checked={ecs()}
            onChange={(on) => {
              setEcs(on);
            }}
          />
        </div>
        <div class="dns__toggle">
          <div class="dns__toggle-text">
            <span class="dns__toggle-label">Disable IPv6 answers</span>
            <span class="dns__hint">Return no AAAA records. Some sites may load differently.</span>
          </div>
          <Switch
            label="Disable IPv6 answers"
            checked={noV6()}
            onChange={(on) => {
              setNoV6(on);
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
