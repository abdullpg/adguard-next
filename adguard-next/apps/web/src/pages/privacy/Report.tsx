import { For, Show } from 'solid-js';
import { api, type ReportCount } from '@adguard/api-client';
import { Banner, Card, Skeleton } from '@adguard/ui';
import { createPolledResource } from '../../app/poll';
import { companyOf } from '../iblock/companies';

const useReport = () => createPolledResource(() => api.privacyReport(), 30000);

const percent = (part: number, whole: number) => (whole ? Math.round((100 * part) / whole) : 0);

/** Skor per aplikasi di komputer ini: berapa persen domain yang dimintanya tidak diblokir daftar filter. */
export const AppScores = () => {
  const [report] = useReport();

  return (
    <Card title="Privacy score by application" hint="This computer, last 7 days. The score is the share of domains an application asked for that your blocklists do not block. Lower means it asks for more trackers. Browsers that use their own secure DNS do not show up here.">
      <Show when={report()} fallback={<Skeleton label="application scores" lines={4} />}>
        {(r) => (
          <Show when={(r().apps?.length ?? 0) > 0} fallback={<p class="privacy__hint">No lookups seen yet. This needs Sluice to run with administrator rights on Windows.</p>}>
            <For each={r().apps}>
              {(a) => (
                <div class="privacy__score">
                  <b classList={{ 'is-low': a.score < 70 }}>{a.score}</b>
                  <strong>{a.name}</strong>
                  <Show when={(a.trackers?.length ?? 0) > 0} fallback={<p>{a.domains} domains, none on your blocklists.</p>}>
                    <details>
                      <summary>{a.trackers!.length} of {a.domains} domains are on your blocklists</summary>
                      <ul class="privacy__domains">
                        <For each={a.trackers}>
                          {(t) => <li><span>{t.name}</span><span>{companyOf(t.name)}, {t.queries}×</span></li>}
                        </For>
                      </ul>
                    </details>
                  </Show>
                </div>
              )}
            </For>
          </Show>
        )}
      </Show>
    </Card>
  );
};

const Counts = (props: { rows: ReportCount[] | null; empty: string; detail: (c: ReportCount) => string }) => (
  <Show when={(props.rows?.length ?? 0) > 0} fallback={<p class="privacy__hint">{props.empty}</p>}>
    <ul class="privacy__domains">
      <For each={props.rows}>{(c) => <li><span>{c.name || 'Unknown'}</span><span>{props.detail(c)}</span></li>}</For>
    </ul>
  </Show>
);

/** Tujuh hari terakhir dibandingkan tujuh hari sebelumnya, untuk semua perangkat. */
export const WeeklyReport = () => {
  const [report] = useReport();
  const day = (i: number) => new Date(Date.now() - (6 - i) * 86400000).toLocaleDateString([], { weekday: 'short' });

  return (
    <Show when={report()} fallback={<Skeleton label="weekly report" lines={6} />}>
      {(r) => {
        const max = () => Math.max(1, ...r().days.map((d) => d.queries));
        const change = () => (r().previous.queries ? percent(r().week.queries - r().previous.queries, r().previous.queries) : null);

        return (
          <>
            <Show when={r().week.queries === 0}>
              <Banner message="No queries are recorded for this week yet. Check that activity recording is on in the privacy settings of the query log." />
            </Show>
            <Card title="This week" hint="All devices, last 7 days.">
              <div class="privacy__stats">
                <div><span>Queries</span><strong>{r().week.queries.toLocaleString()}</strong></div>
                <div><span>Blocked</span><strong>{r().week.blocked.toLocaleString()} ({percent(r().week.blocked, r().week.queries)}%)</strong></div>
                <div><span>Compared with the week before</span><strong>{change() === null ? 'No data' : `${change()! > 0 ? '+' : ''}${change()}%`}</strong></div>
              </div>
              <ul class="privacy__bars" aria-label="Queries per day">
                <For each={r().days}>
                  {(d, i) => (
                    <li title={`${d.queries} queries, ${d.blocked} blocked`}>
                      <span><i style={{ height: `${(d.queries / max()) * 100}%` }} /></span>
                      {day(i())}
                    </li>
                  )}
                </For>
              </ul>
            </Card>
            <Card title="Most blocked">
              <Counts rows={r().top_blocked} empty="Nothing was blocked this week." detail={(c) => `${companyOf(c.name)}, ${c.queries}×`} />
            </Card>
            <Card title="By device">
              <Counts rows={r().devices} empty="No devices yet." detail={(c) => `${c.queries.toLocaleString()} queries, ${percent(c.blocked, c.queries)}% blocked`} />
            </Card>
          </>
        );
      }}
    </Show>
  );
};
