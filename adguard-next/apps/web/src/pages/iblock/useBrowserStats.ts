import { api } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';

/** Laporan semua salinan iBlock, dijumlahkan. */
export const useBrowserStats = () => {
  const [clients, { mutate }] = createPolledResource(() => api.iblockStats(), 10000);
  const blocked = () => (clients() ?? []).reduce((a, c) => a + c.blocked, 0);
  const hourly = () => Array.from({ length: 24 }, (_, i) => (clients() ?? []).reduce((a, c) => a + (c.hourly[i] ?? 0), 0));
  const daily = () => Array.from({ length: 30 }, (_, i) => (clients() ?? []).reduce((a, c) => a + (c.daily[i] ?? 0), 0));
  const top = () => {
    const sum = new Map<string, number>();
    for (const c of clients() ?? []) for (const d of c.top) sum.set(d.domain, (sum.get(d.domain) ?? 0) + d.count);

    return [...sum].sort((x, y) => y[1] - x[1]);
  };

  return { clients, mutate, blocked, hourly, daily, top };
};
