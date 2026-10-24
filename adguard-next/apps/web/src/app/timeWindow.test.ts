import { describe, expect, it } from 'vitest';
import { bucketWindow } from './timeWindow';

const now = new Date(2026, 9, 23, 15, 42, 10); // 23 Okt 2026 15:42 waktu lokal

describe('bucketWindow', () => {
  it('last hourly point is the current hour', () => {
    const w = bucketWindow(23, 24, 'hours', now);
    expect(new Date(w.from).getHours()).toBe(15);
    expect(new Date(w.from).getMinutes()).toBe(0);
    expect(w.to - w.from).toBe(3600_000);
  });
  it('earlier points step back one hour each', () => {
    const last = bucketWindow(23, 24, 'hours', now);
    const first = bucketWindow(0, 24, 'hours', now);
    expect(last.from - first.from).toBe(23 * 3600_000);
  });
  it('daily points cover a local calendar day', () => {
    const w = bucketWindow(6, 7, 'days', now);
    expect(new Date(w.from).getDate()).toBe(23);
    expect(new Date(w.from).getHours()).toBe(0);
    expect(bucketWindow(0, 7, 'days', now).from).toBeLessThan(w.from);
  });
});
