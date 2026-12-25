import { For, Show, createResource, createSignal } from 'solid-js';
import { Button, StatusPill } from '@adguard/ui';
import { PacketView } from './PacketView';
import { api } from '@adguard/api-client';
import { REASON_LABELS, firstRuleText, type QueryRow } from '../model';
import { applyRuleAction, blockRuleFor, allowRuleFor, isValidHostname, type RuleAction } from '../actions';
import './QueryDetail.css';

type Props = {
  row: QueryRow;
  /** Dipanggil setelah aturan berubah, dengan pesan untuk pengguna. */
  onChanged: (message: string) => void;
};

const STATUS_PILL = {
  blocked: { tone: 'blocked', label: 'Blocked', icon: 'block' },
  allowed: { tone: 'allowed', label: 'Allowed', icon: 'check' },
  cached: { tone: 'on', label: 'Cached', icon: 'bolt' },
} as const;

/** Panel detail untuk satu query: alasan, aturan yang cocok, dan aksi satu klik. */
export const QueryDetail = (props: Props) => {
  const [busy, setBusy] = createSignal<RuleAction | null>(null);
  const [error, setError] = createSignal('');
  const [showPacket, setShowPacket] = createSignal(false);
  // `id` memuat waktu mentah dari API di depan; endpoint packet mencari entri dengan waktu persis itu.
  const rawTime = () => props.row.id.split('|')[0];

  const rule = () => firstRuleText(props.row);
  // Konteks hanya untuk domain yang diblokir, dari catatan lokal. Gagal memuat tidak mengganggu panel utama.
  const [context] = createResource(
    () => (props.row.status === 'blocked' ? props.row.domain : null),
    (d) => api.domainContext(d).catch(() => null),
  );
  const when = (ms: number) => (ms ? new Date(ms).toLocaleString() : '—');
  const pill = () => STATUS_PILL[props.row.status];
  const canAct = () => isValidHostname(props.row.domain);
  const reasonText = () => REASON_LABELS[props.row.reason] ?? props.row.reason;

  const act = async (action: RuleAction) => {
    setBusy(action);
    setError('');
    try {
      props.onChanged(await applyRuleAction(props.row.domain, action));
    } catch {
      setError('Could not save the rule. Try again.');
    } finally {
      setBusy(null);
    }
  };

  const allowFor = async (minutes: number, label: string) => {
    setBusy('allow');
    setError('');
    try {
      await api.tempAllow(props.row.domain, minutes);
      props.onChanged(`${props.row.domain} is allowed for ${label}. The rule removes itself after that.`);
    } catch {
      setError('Could not allow it for a while. If you already have your own allow rule for it, nothing needs to change.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div class="query-detail">
      <dl class="query-detail__facts">
        <dt>Client</dt>
        <dd>{props.row.client}</dd>
        <dt>Time</dt>
        <dd>{props.row.time}</dd>
        <dt>Type</dt>
        <dd>{props.row.type}</dd>
        <dt>Answer</dt>
        <dd class="query-detail__mono">{props.row.answer}</dd>
        <dt>Result</dt>
        <dd>
          <StatusPill tone={pill().tone} label={pill().label} icon={pill().icon} />
        </dd>
        <dt>Why</dt>
        <dd>{reasonText()}</dd>
        <dt>Matched rule</dt>
        <dd class="query-detail__mono">{rule() ?? 'None'}</dd>
      </dl>

      <Show when={props.row.status === 'blocked'}>
        <section class="query-detail__context" aria-label="Block context">
          <h3>Block context</h3>
          <Show when={context()} fallback={<p class="query-detail__hint">{context.loading ? 'Loading…' : 'No local history is available for this domain.'}</p>}>
            {(c) => (
              <>
                <dl class="query-detail__facts">
                  <dt>Requested</dt>
                  <dd>{c().queries.toLocaleString()} {c().queries === 1 ? 'time' : 'times'}, {c().blocked.toLocaleString()} blocked</dd>
                  <dt>First / last seen</dt>
                  <dd>{when(c().first_seen)} / {when(c().last_seen)}</dd>
                  <dt>Asked by</dt>
                  <dd>{c().clients.map((x) => `${x.client} (${x.queries})`).join(', ') || '—'}</dd>
                  <dt>Matched by</dt>
                  <dd>
                    <Show when={c().rules.length > 0} fallback="Rule details were not recorded for these queries.">
                      <For each={c().rules}>
                        {(r) => (
                          <div>
                            <code>{r.rule}</code> in {r.list_name || `list ${r.list_id}`} ({r.queries.toLocaleString()}×)
                            <Show when={r.list_updated > 0}> · list updated {new Date(r.list_updated).toLocaleDateString()}</Show>
                          </div>
                        )}
                      </For>
                    </Show>
                  </dd>
                </dl>
                <p class="query-detail__hint">{c().source}</p>
              </>
            )}
          </Show>
        </section>
      </Show>

      <Show when={props.row.status === 'blocked' && canAct()}>
        <div class="query-detail__actions" role="group" aria-label="Allow for a while">
          <span class="query-detail__hint">Allow for a while:</span>
          <For each={[[10, '10 minutes'], [60, '1 hour'], [1440, '1 day']] as const}>
            {([minutes, label]) => (
              <Button variant="outlined" disabled={busy() !== null} onClick={() => void allowFor(minutes, label)}>
                {label}
              </Button>
            )}
          </For>
        </div>
      </Show>

      <div class="query-detail__actions">
        <Button variant="filled" icon="block" loading={busy() === 'block'} disabled={busy() !== null || !canAct()} onClick={() => act('block')}>
          Block domain
        </Button>
        <Button variant="tonal" icon="check" loading={busy() === 'allow'} disabled={busy() !== null || !canAct()} onClick={() => act('allow')}>
          Allow domain
        </Button>
      </div>
      <Show when={!canAct()}>
        <span class="query-detail__error" role="alert">This name is not a valid hostname, so no rule can be made from it.</span>
      </Show>
      <div class="query-detail__hint query-detail__rules">
        <span>Blocking adds</span>
        <code>{blockRuleFor(props.row.domain)}</code>
        <span>Allowing adds</span>
        <code>{allowRuleFor(props.row.domain)}</code>
        <span>The opposite rule is removed.</span>
      </div>

      <Button variant="text" icon="data_object" onClick={() => setShowPacket((s) => !s)}>
        {showPacket() ? 'Hide packet' : 'Inspect packet'}
      </Button>
      <Show when={showPacket()}>
        <PacketView time={rawTime()} />
      </Show>

      <Show when={error()}>
        <span class="query-detail__error" role="alert">{error()}</span>
      </Show>
    </div>
  );
};
