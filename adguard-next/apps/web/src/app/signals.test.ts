import { describe, expect, it } from 'vitest';
import type { Performance } from '@adguard/api-client';
import { detectSignals } from './signals';

const perf = (over: Partial<Performance> & { status?: Record<string, number> }): Performance => ({
  window_seconds: 900,
  queries: 1000,
  qps_avg: 1,
  qps_peak: 2,
  resolved: { samples: 900, p50: 10, p95: 40, p99: 60, max: 100 },
  uncached: { samples: 400, p50: 25, p95: 60, p99: 80, max: 100 },
  cache: { known: 900, hits: 500, ratio: 0.55 },
  status: { NOERROR: 950, NXDOMAIN: 50 },
  timeline: [],
  process: { heap_mb: 10, rss_mb: 50, goroutines: 20, cpu_percent: 1 },
  note: '',
  ...over,
});

const base = perf({ queries: 20000, status: { NOERROR: 19000, NXDOMAIN: 1000 } });

describe('detectSignals', () => {
  it('stays quiet on normal traffic', () => {
    expect(detectSignals(perf({}), base)).toEqual([]);
  });

  it('flags an NXDOMAIN spike with causes that are not conclusions', () => {
    const s = detectSignals(perf({ status: { NOERROR: 700, NXDOMAIN: 300 } }), base);
    expect(s.map((x) => x.id)).toEqual(['nxdomain']);
    expect(s[0].causes.join(' ')).toContain('not proof');
  });

  it('flags a rate surge and slow lookups', () => {
    const s = detectSignals(perf({ qps_avg: 5, resolved: { samples: 900, p50: 40, p95: 400, p99: 600, max: 900 } }), base);
    expect(s.map((x) => x.id).sort()).toEqual(['latency', 'rate']);
  });

  it('flags many failures', () => {
    const s = detectSignals(perf({ status: { NOERROR: 800, SERVFAIL: 200 } }), base);
    expect(s.map((x) => x.id)).toContain('failures');
  });

  it('refuses to guess from too little data', () => {
    expect(detectSignals(perf({ queries: 10, status: { NXDOMAIN: 10 } }), base)).toEqual([]);
    expect(detectSignals(perf({ status: { NXDOMAIN: 900, NOERROR: 100 } }), perf({ queries: 50 }))).toEqual([]);
  });
});
