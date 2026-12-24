import { api } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';

/** Laporan semua salinan iBlock, dijumlahkan. */
export const useBrowserStats = () => {
  const [clients, { mutate }] = createPolledResource(() => api.iblockStats(), 10000);
  const blocked = () => (clients() ?? []).reduce((a, c) => a + c.blocked, 0);
  const recent = () => (clients() ?? []).reduce((a, c) => a + (c.recent ?? 0), 0);
  const hourly = () => Array.from({ length: 24 }, (_, i) => (clients() ?? []).reduce((a, c) => a + (c.hourly[i] ?? 0), 0));
  const daily = () => Array.from({ length: 30 }, (_, i) => (clients() ?? []).reduce((a, c) => a + (c.daily[i] ?? 0), 0));
  const top = () => {
    const sum = new Map<string, number>();
    for (const c of clients() ?? []) for (const d of c.top) sum.set(d.domain, (sum.get(d.domain) ?? 0) + d.count);

    return [...sum].sort((x, y) => y[1] - x[1]);
  };

  const perDay = (key: 'daily_bytes' | 'daily_requests') =>
    Array.from({ length: 30 }, (_, i) => (clients() ?? []).reduce((a, c) => a + (c[key]?.[i] ?? 0), 0));
  const dailyBytes = () => perDay('daily_bytes');
  const dailyRequests = () => perDay('daily_requests');
  const topBytes = () => {
    const sum = new Map<string, { domain: string; requests: number; bytes: number }>();
    for (const c of clients() ?? []) {
      for (const d of c.top_bytes ?? []) {
        const s = sum.get(d.domain) ?? { domain: d.domain, requests: 0, bytes: 0 };
        sum.set(d.domain, { domain: d.domain, requests: s.requests + d.requests, bytes: s.bytes + d.bytes });
      }
    }

    return [...sum.values()].sort((x, y) => y.bytes - x.bytes);
  };

  return { clients, mutate, blocked, recent, hourly, daily, top, dailyBytes, dailyRequests, topBytes };
};
