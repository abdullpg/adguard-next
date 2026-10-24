import { For, Show, createResource, createSignal } from 'solid-js';
import { Banner, Button, Card, Chip, ListItem, TextArea, TextField } from '@adguard/ui';
import { api, type CheckHostResponse, type LookupResponse, type RuleTestResponse } from '@adguard/api-client';
import { navigate } from '../../app/router';
import {
  MAX_HOSTS, MAX_RESOLVERS, PUBLIC_RESOLVERS, explainError, parseHosts, parseResolvers, validName,
} from '../../app/commandCenter';
import './command-center.css';

const QTYPES = ['A', 'AAAA', 'CNAME'];
const FAIL_STATUS = new Set(['SERVFAIL', 'REFUSED', 'FORMERR', 'NOTIMP']);

const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? `${fallback} ${e.message.slice(0, 200)}` : fallback);

/** Pencarian dan perbandingan resolver. Hanya bertanya; tidak mengubah pengaturan apa pun. */
const LookupCard = () => {
  const [name, setName] = createSignal('');
  const [types, setTypes] = createSignal<string[]>(QTYPES);
  const [custom, setCustom] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [result, setResult] = createSignal<LookupResponse | null>(null);

  const resolvers = () => parseResolvers(custom());
  const toggleType = (t: string) => setTypes((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  const addResolver = (v: string) => {
    if (!resolvers().includes(v)) setCustom((c) => (c.trim() ? `${c.trim()}\n${v}` : v));
  };

  const problem = () => {
    if (name() && !validName(name())) return 'Enter a host name such as example.org (not an IP address).';
    if (resolvers().length > MAX_RESOLVERS) return `Compare at most ${MAX_RESOLVERS} resolvers at a time.`;
    if (types().length === 0) return 'Pick at least one record type.';

    return '';
  };

  const run = async () => {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await api.lookup(name().trim().toLowerCase().replace(/\.$/, ''), types(), resolvers()));
    } catch (e) {
      setError(errText(e, 'The lookup could not run.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Look up and compare resolvers" hint="Sends real DNS questions to the resolvers you choose. Nothing is saved or changed.">
      <TextField label="Host name" value={name()} placeholder="example.org" onInput={(e) => setName(e.currentTarget.value)} error={problem() && name() ? problem() : undefined} />
      <div class="cc__chips" role="group" aria-label="Record types">
        <For each={QTYPES}>{(t) => <Chip selected={types().includes(t)} onClick={() => toggleType(t)}>{t}</Chip>}</For>
      </div>
      <TextArea
        label="Resolvers to compare (one per line). Leave empty to use your configured upstreams."
        rows={3}
        value={custom()}
        placeholder={'1.1.1.1\ntls://dns.example'}
        onInput={(e) => setCustom(e.currentTarget.value)}
      />
      <div class="cc__chips" aria-label="Add a public resolver">
        <For each={PUBLIC_RESOLVERS}>{(r) => <Chip selected={false} onClick={() => addResolver(r.value)}>{`+ ${r.label}`}</Chip>}</For>
      </div>
      <div class="cc__actions">
        <Button variant="filled" icon="search" loading={busy()} disabled={busy() || !validName(name()) || !!problem()} onClick={() => void run()}>
          {busy() ? 'Looking up…' : 'Look up'}
        </Button>
        <span class="cc__muted">Up to {MAX_RESOLVERS} resolvers, 5 seconds each.</span>
      </div>

      <Show when={error()}>
        <Banner message={error()} />
      </Show>

      <Show when={result()}>
        {(r) => (
          <div class="cc__result" aria-live="polite">
            <For each={r().comparison}>
              {(c) => (
                <p class="cc__compare" classList={{ 'is-diff': !c.same }}>
                  <strong>{c.qtype}</strong>{' '}
                  {c.answered === 0 ? 'No resolver answered.' : c.same ? `All ${c.answered} resolvers agree.` : c.note}
                </p>
              )}
            </For>
            <div class="cc__table" role="table" aria-label="Lookup results">
              <For each={r().results}>
                {(x) => (
                  <div class="cc__row" role="row">
                    <span class="cc__resolver" role="cell">{x.upstream}</span>
                    <span class="cc__type" role="cell">{x.qtype}</span>
                    <span class="cc__rcode" classList={{ 'is-error': !!x.error || (!!x.rcode && x.rcode !== 'NOERROR' && x.rcode !== 'NXDOMAIN') }} role="cell">{x.error ? x.error : x.rcode}</span>
                    <span class="cc__answers" role="cell">
                      <Show when={!x.error} fallback={<span class="cc__muted">{explainError(x.error!)}</span>}>
                        <Show when={x.answers.length > 0} fallback={<span class="cc__muted">{x.rcode === 'NXDOMAIN' ? 'Name does not exist' : 'No records'}</span>}>
                          <For each={x.answers}>{(a) => <code>{a.type === 'CNAME' ? `→ ${a.value}` : a.value} <small>ttl {a.ttl}</small></code>}</For>
                        </Show>
                      </Show>
                    </span>
                    <span class="cc__ms" role="cell">{x.elapsed_ms.toFixed(0)} ms</span>
                  </div>
                )}
              </For>
            </div>
          </div>
        )}
      </Show>
    </Card>
  );
};

const VERDICT = { blocked: 'Blocked', allowed: 'Allowed by exception', no_match: 'No match' } as const;

/** Menguji aturan: usulan (tidak disimpan) dan filter yang sedang aktif. */
const RuleTestCard = () => {
  const [rules, setRules] = createSignal('');
  const [hosts, setHosts] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [out, setOut] = createSignal<RuleTestResponse | null>(null);
  const [live, setLive] = createSignal<{ host: string; res: CheckHostResponse }[] | null>(null);

  const list = () => parseHosts(hosts());
  const tooMany = () => list().length > MAX_HOSTS;
  const badHost = () => list().find((h) => !validName(h));

  const loadCurrent = async () => {
    try {
      setRules(((await api.filteringStatus()).user_rules ?? []).join('\n'));
    } catch (e) {
      setError(errText(e, 'Could not load your current rules.'));
    }
  };

  const testProposed = async () => {
    setBusy(true);
    setError('');
    setOut(null);
    try {
      setOut(await api.testRules(rules().split('\n'), list()));
    } catch (e) {
      setError(errText(e, 'The test could not run.'));
    } finally {
      setBusy(false);
    }
  };

  const testLive = async () => {
    setBusy(true);
    setError('');
    setLive(null);
    try {
      setLive(await Promise.all(list().map(async (host) => ({ host, res: await api.checkHost(host) }))));
    } catch (e) {
      setError(errText(e, 'The live check could not run.'));
    } finally {
      setBusy(false);
    }
  };

  const hostProblem = () => (tooMany() ? `Test at most ${MAX_HOSTS} hosts at a time.` : badHost() ? `“${badHost()}” is not a valid host name.` : '');

  return (
    <Card title="Test rules" hint="Tests only. Nothing here saves a rule or changes a setting. To keep a rule, use Filtering & rules.">
      <TextArea label="Rules to try (optional)" rows={4} value={rules()} placeholder="||ads.example.org^" onInput={(e) => setRules(e.currentTarget.value)} />
      <div class="cc__actions">
        <Button variant="text" onClick={() => void loadCurrent()}>Use my current custom rules</Button>
      </div>
      <TextArea label="Hosts to test (up to 20, separated by lines or commas)" rows={2} value={hosts()} placeholder="ads.example.org, cdn.example.org" onInput={(e) => setHosts(e.currentTarget.value)} />
      <Show when={hostProblem() && hosts().trim()}>
        <p class="cc__error" role="alert">{hostProblem()}</p>
      </Show>
      <div class="cc__actions">
        <Button variant="filled" loading={busy()} disabled={busy() || list().length === 0 || !!hostProblem()} onClick={() => void testProposed()}>Test these rules</Button>
        <Button variant="tonal" disabled={busy() || list().length === 0 || !!hostProblem()} onClick={() => void testLive()}>Check against live filters</Button>
      </div>

      <Show when={error()}>
        <Banner message={error()} />
      </Show>

      <Show when={out()}>
        {(o) => (
          <div aria-live="polite">
            <Show when={!o().valid}><p class="cc__error">These rules could not be loaded: {o().error}</p></Show>
            <For each={o().hosts}>
              {(h) => (
                <ListItem
                  headline={h.host}
                  supporting={h.rule ? `Rule: ${h.rule}` : undefined}
                  trailing={<span class="cc__verdict" data-verdict={h.verdict}>{VERDICT[h.verdict]}</span>}
                />
              )}
            </For>
            <p class="cc__muted">{o().note}</p>
          </div>
        )}
      </Show>

      <Show when={live()}>
        {(l) => (
          <div aria-live="polite">
            <h3 class="cc__sub">Live filters</h3>
            <For each={l()}>
              {(x) => (
                <ListItem
                  headline={x.host}
                  supporting={x.res.rules?.length ? `Rule: ${x.res.rules.map((r) => r.text).join(', ')}` : x.res.service_name ? `Service: ${x.res.service_name}` : undefined}
                  trailing={<span class="cc__verdict" data-verdict={x.res.reason.startsWith('Filtered') ? 'blocked' : x.res.reason.startsWith('NotFilteredWhiteList') ? 'allowed' : 'no_match'}>{x.res.reason}</span>}
                />
              )}
            </For>
            <p class="cc__muted">This uses your real, current filters and protection settings. It reads only.</p>
          </div>
        )}
      </Show>
    </Card>
  );
};

/** Kegagalan terbaru dari query log, supaya galat bisa ditelusuri tanpa membuka log penuh. */
const FailuresCard = () => {
  const [log, { refetch }] = createResource(() => api.queryLog({ limit: 500 }).then((r) => r.data).catch(() => null));
  const failed = () => (log() ?? []).filter((i) => i.status && FAIL_STATUS.has(i.status)).slice(0, 15);

  return (
    <Card title="Recent failed lookups" hint="From the latest 500 logged queries. NXDOMAIN is a normal answer and is not listed here.">
      <Show when={log()} fallback={<p class="cc__muted">{log.loading ? 'Loading…' : 'The query log is not available.'}</p>}>
        <Show when={failed().length > 0} fallback={<p class="cc__muted">No failed lookups in the latest 500 queries.</p>}>
          <For each={failed()}>
            {(i) => (
              <ListItem
                headline={i.question.name}
                supporting={`${i.client} · ${new Date(i.time).toLocaleTimeString()} · via ${i.upstream ?? 'unknown upstream'}`}
                trailing={<span class="cc__verdict" data-verdict="blocked">{i.status}</span>}
              />
            )}
          </For>
        </Show>
      </Show>
      <div class="cc__actions">
        <Button variant="text" icon="refresh" onClick={() => void refetch()}>Refresh</Button>
        <Button variant="text" icon="receipt_long" onClick={() => navigate('query-log')}>Open query log</Button>
        <Button variant="text" icon="stethoscope" onClick={() => navigate('diagnostics')}>Run resolver checks</Button>
      </div>
    </Card>
  );
};

export const CommandCenterPage = () => (
  <div class="cc">
    <Banner message="Every tool here only asks questions or tests. None of them changes your configuration." />
    <LookupCard />
    <RuleTestCard />
    <FailuresCard />
  </div>
);
