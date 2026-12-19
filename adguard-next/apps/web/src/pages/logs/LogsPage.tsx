import { Show, createEffect, createResource, createSignal } from 'solid-js';

const retentionOptions = [
  { value: '1h', label: '1 hour' },
  { value: '24h', label: '24 hours' },
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
];
import { Banner, Button, Card, Select, Switch, Snackbar } from '@adguard/ui';
import { api } from '@adguard/api-client';
import { ClearLogConfirm } from './components/ClearLogConfirm';
import './logs.css';

/** Pilihan retention dipetakan ke jam, lalu ke milidetik untuk API. */
const HOURS: Record<string, number> = { '1h': 1, '24h': 24, '7d': 168, '30d': 720 };
const toHours = (ms: number) => Object.keys(HOURS).find((k) => HOURS[k] * 3600000 === ms) ?? '24h';

export const LogsPage = () => {
  const [qlog, { refetch: refetchQlog }] = createResource(() => api.queryLogConfig());
  const [stats, { refetch: refetchStats }] = createResource(() => api.statsConfig());

  const [logOn, setLogOn] = createSignal(true);
  const [anonymize, setAnonymize] = createSignal(false);
  const [statsOn, setStatsOn] = createSignal(true);
  const [logRetention, setLogRetention] = createSignal('24h');
  const [statsRetention, setStatsRetention] = createSignal('7d');
  const [confirming, setConfirming] = createSignal(false);
  const [message, setMessage] = createSignal('');

  createEffect(() => {
    const c = qlog();
    if (c) {
      setLogOn(c.enabled);
      setLogRetention(toHours(c.interval));
      setAnonymize(c.anonymize_client_ip);
    }
  });

  createEffect(() => {
    const c = stats();
    if (c) {
      setStatsOn(c.enabled);
      setStatsRetention(toHours(c.interval));
    }
  });

  const saveQueryLog = async (patch: { enabled?: boolean; retention?: string; anonymize?: boolean }) => {
    const current = qlog();
    if (!current) return;
    setMessage('');
    const next = {
      ...current,
      enabled: patch.enabled ?? logOn(),
      interval: HOURS[patch.retention ?? logRetention()] * 3600000,
      anonymize_client_ip: patch.anonymize ?? anonymize(),
    };
    try {
      await api.queryLogConfigUpdate(next);
      setMessage('Saved.');
    } catch {
      setMessage('Could not save query log settings.');
    } finally {
      void refetchQlog();
    }
  };

  const saveStats = async (patch: { enabled?: boolean; retention?: string }) => {
    const current = stats();
    if (!current) return;
    setMessage('');
    const next = {
      enabled: patch.enabled ?? statsOn(),
      interval: HOURS[patch.retention ?? statsRetention()] * 3600000,
    };
    try {
      await api.statsConfigUpdate(next);
      setMessage('Saved.');
    } catch {
      setMessage('Could not save statistics settings.');
    } finally {
      void refetchStats();
    }
  };

  const clearLog = async () => {
    setConfirming(false);
    try {
      await api.queryLogClear();
      setMessage('Query log cleared.');
    } catch {
      setMessage('Could not clear the query log.');
    }
  };

  return (
    <div class="logs">
      <Show when={qlog.error || stats.error}>
        <Banner message="Could not load log and statistics settings." action={{ label: 'Retry', onClick: () => { void refetchQlog(); void refetchStats(); } }} />
      </Show>

      <Card title="Query log">
        <Switch
          label="Enable query log"
          checked={logOn()}
          onChange={(on) => {
            setLogOn(on);
            void saveQueryLog({ enabled: on });
          }}
        />
        <Select
          id="log-retention"
          label="Keep query log for"
          value={logRetention()}
          options={retentionOptions}
          onChange={(v) => {
            setLogRetention(v);
            void saveQueryLog({ retention: v });
          }}
        />
        <Switch
          label="Anonymize client IP"
          checked={anonymize()}
          onChange={(on) => {
            setAnonymize(on);
            void saveQueryLog({ anonymize: on });
          }}
        />
      </Card>

      <Card title="Statistics">
        <Switch
          label="Enable statistics"
          checked={statsOn()}
          onChange={(on) => {
            setStatsOn(on);
            void saveStats({ enabled: on });
          }}
        />
        <Select
          id="stats-retention"
          label="Keep statistics for"
          value={statsRetention()}
          options={retentionOptions}
          onChange={(v) => {
            setStatsRetention(v);
            void saveStats({ retention: v });
          }}
        />
      </Card>

      <Card title="Danger zone" class="logs__danger">
        <Show
          when={confirming()}
          fallback={
            <div class="logs__danger-row">
              <span>Clearing the query log removes every stored entry.</span>
              <Button variant="danger" icon="delete" onClick={() => setConfirming(true)}>
                Clear query log
              </Button>
            </div>
          }
        >
          <ClearLogConfirm onCancel={() => setConfirming(false)} onConfirm={() => void clearLog()} />
        </Show>
      </Card>

      <Show when={message()}>
        <Snackbar message={message()} />
      </Show>
    </div>
  );
};
