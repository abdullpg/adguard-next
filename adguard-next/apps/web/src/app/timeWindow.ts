/** Jendela waktu satu titik grafik (jam atau hari), dihitung dari waktu sekarang. */
export type TimeWindow = { from: number; to: number };

export const bucketWindow = (index: number, count: number, unit: 'hours' | 'days', now = new Date()): TimeWindow => {
  const ago = count - 1 - index;
  if (unit === 'hours') {
    const start = new Date(now);
    start.setMinutes(0, 0, 0);
    start.setHours(start.getHours() - ago);

    return { from: start.getTime(), to: start.getTime() + 3600_000 };
  }
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - ago);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);

  return { from: start.getTime(), to: end.getTime() };
};

export const windowLabel = (w: TimeWindow, unit: 'hours' | 'days') => {
  const f = new Date(w.from);
  const t = new Date(w.to);
  if (unit === 'days') return f.toLocaleDateString();
  const hm = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  return `${f.toLocaleDateString()} ${hm(f)}–${hm(t)}`;
};
