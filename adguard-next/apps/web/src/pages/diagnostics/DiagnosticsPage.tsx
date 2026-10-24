import { For, Show, createEffect, createResource, createSignal, on } from 'solid-js';
import { Banner, Button, Card, ListItem, StatusPill, TextField } from '@adguard/ui';
import { api, type ResolverCheckResult, type UpstreamReport } from '@adguard/api-client';
import './diagnostics.css';

const PILL: Record<ResolverCheckResult['status'], { tone: 'allowed' | 'warning' | 'blocked'; label: string; icon: string }> = {
  ok: { tone: 'allowed', label: 'OK', icon: 'check' },
  warn: { tone: 'warning', label: 'Warning', icon: 'warning' },
  fail: { tone: 'blocked', label: 'Failed', icon: 'error' },
};

const STORAGE_KEY = 'sluice.diag.upstream';

/** Nilai yang diingat. Akses storage dibungkus try karena bisa dimatikan di mode privat. */
const remembered = (): string | null => {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
};

const remember = (value: string) => {
  try {
    localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // Tidak apa-apa, nilai hanya tidak tersimpan.
  }
};

/** Diagnostik resolver (IPv4, IPv6, DNSSEC) dan pengukuran upstream berulang. */
export const DiagnosticsPage = () => {
  // Alamat terakhir diingat di browser ini. Kalau belum pernah diisi, pakai upstream yang dipakai Sluice.
  const [upstream, setUpstream] = createSignal(remembered() ?? '');
  const [dnsInfo] = createResource(() => api.dnsInfo().catch(() => null));
  // Belum ada alamat tersimpan: pakai upstream pertama yang sedang dipakai Sluice.
  createEffect(on(dnsInfo, (info) => {
    const first = info?.upstream_dns?.[0];
    if (first && !upstream()) setUpstream(first);
  }));
  const [checks, setChecks] = createSignal<ResolverCheckResult[] | null>(null);
  const [report, setReport] = createSignal<UpstreamReport | null>(null);
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [history, { refetch }] = createResource(() => api.upstreamHistory().catch(() => []));

  const run = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
      void refetch();
    }
  };

  return (
    <div class="diagnostics">
      <Show when={error()}>
        <Banner message={error()} />
      </Show>

      <Card title="Upstream server">
        <TextField
          id="diag-upstream"
          name="upstream"
          label="Address (IP, DoH or DoT URL)"
          value={upstream()}
          onInput={(e) => {
            setUpstream(e.currentTarget.value);
            remember(e.currentTarget.value);
          }}
        />
        <div class="diagnostics__actions">
          <Button variant="filled" icon="fact_check" loading={busy()} disabled={busy()} onClick={() =>
            run(async () => setChecks((await api.resolverDiagnose(upstream())).checks))}>
            Run resolver checks
          </Button>
          <Button variant="tonal" icon="speed" disabled={busy()} onClick={() =>
            run(async () => setReport(await api.upstreamDiagnose(upstream(), 5)))}>
            Measure 5 times
          </Button>
        </div>
      </Card>

      <Show when={checks()}>
        {(list) => (
          <Card title="Resolver checks">
            <For each={list()}>
              {(c) => (
                <ListItem
                  headline={c.name.replace(/_/g, ' ')}
                  supporting={c.detail}
                  trailing={<StatusPill tone={PILL[c.status].tone} label={PILL[c.status].label} icon={PILL[c.status].icon} />}
                />
              )}
            </For>
          </Card>
        )}
      </Show>

      <Show when={report()}>
        {(r) => (
          <Card title="Measurement">
            <ListItem headline="Answered" trailing={<span>{r().answered} of {r().attempts}</span>} />
            <ListItem headline="Median" trailing={<span>{r().median_ms.toFixed(1)} ms</span>} />
            <ListItem headline="95th percentile" trailing={<span>{r().p95_ms.toFixed(1)} ms</span>} />
            <Show when={r().failures}>
              <ListItem headline="Failures" supporting={JSON.stringify(r().failures)} />
            </Show>
          </Card>
        )}
      </Show>

      <Card title="Recent measurements">
        <Show when={(history() ?? []).length > 0} fallback={<p class="diagnostics__empty">No measurements yet.</p>}>
          <For each={history()}>
            {(h) => <ListItem headline={h.upstream} supporting={`${h.answered}/${h.attempts} answered · median ${h.median_ms.toFixed(1)} ms`} />}
          </For>
        </Show>
      </Card>
    </div>
  );
};
