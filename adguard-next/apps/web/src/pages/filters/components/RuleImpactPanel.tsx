import { For, Show } from 'solid-js';
import type { ImpactGroup, RuleImpact } from '@adguard/api-client';
import './RuleImpactPanel.css';

export type ImpactState = { status: 'idle' } | { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: RuleImpact };

const Group = (props: { title: string; empty: string; group: ImpactGroup; hint?: string }) => (
  <section class="impact__group">
    <h3>{props.title}</h3>
    <Show when={props.group.queries > 0} fallback={<p class="impact__muted">{props.empty}</p>}>
      <p>
        <strong>{props.group.queries.toLocaleString()}</strong> {props.group.queries === 1 ? 'query' : 'queries'} across{' '}
        <strong>{props.group.domains.toLocaleString()}</strong> {props.group.domains === 1 ? 'domain' : 'domains'}.
      </p>
      <ul class="impact__top">
        <For each={props.group.top}>
          {(d) => (
            <li>
              <span class="impact__domain">{d.domain}</span>
              <span class="impact__muted">
                {d.queries.toLocaleString()} × · {d.clients} {d.clients === 1 ? 'client' : 'clients'}
              </span>
            </li>
          )}
        </For>
      </ul>
      <Show when={props.hint}>
        <p class="impact__muted">{props.hint}</p>
      </Show>
    </Show>
  </section>
);

/** Dampak aturan usulan terhadap query terekam. Hanya membaca; tidak mengubah apa pun. */
export const RuleImpactPanel = (props: { state: ImpactState }) => (
  <div class="impact" aria-live="polite">
    <Show when={props.state.status === 'loading'}>
      <p class="impact__muted">Replaying recent queries against the new rules…</p>
    </Show>
    <Show when={props.state.status === 'error' && props.state}>
      {(s) => <p class="impact__error">Impact could not be calculated. {(s() as { message: string }).message}</p>}
    </Show>
    <Show when={props.state.status === 'ready' && (props.state as { data: RuleImpact }).data}>
      {(d) => (
        <>
          <Show when={!d().valid}>
            <p class="impact__error">These rules could not be loaded: {d().error}</p>
          </Show>
          <Show when={d().valid}>
            <p class="impact__muted">
              Based on {d().sample.queries.toLocaleString()} recorded queries ({d().sample.domains.toLocaleString()} domains
              {d().sample.since ? `, since ${new Date(d().sample.since).toLocaleString()}` : ''}).
            </p>
            <Group
              title="Would start being blocked"
              empty="No recorded query that was allowed matches the new rules."
              group={d().newly_blocked}
            />
            <Group
              title="Would no longer be blocked by a removed rule"
              empty="No recorded block depended on a rule you removed."
              group={d().allowed_again}
              hint="A blocklist may still block these."
            />
            <Show when={d().duplicates.length > 0}>
              <section class="impact__group">
                <h3>Duplicate rules</h3>
                <ul class="impact__top">
                  <For each={d().duplicates}>{(r) => <li><span class="impact__domain">{r}</span></li>}</For>
                </ul>
              </section>
            </Show>
            <Show when={d().conflicts.length > 0}>
              <section class="impact__group">
                <h3>Conflicting rules</h3>
                <ul class="impact__top">
                  <For each={d().conflicts}>{(r) => <li><span class="impact__domain">{r}</span></li>}</For>
                </ul>
                <p class="impact__muted">The exception wins, so the blocking rule has no effect.</p>
              </section>
            </Show>
            <p class="impact__note">{d().note}</p>
          </Show>
        </>
      )}
    </Show>
  </div>
);
