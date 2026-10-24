import type { Performance } from '@adguard/api-client';

/** Pola tak biasa di DNS. Ini sinyal untuk diperiksa, bukan bukti serangan atau malware. */
export type Signal = {
  id: 'nxdomain' | 'rate' | 'latency' | 'failures';
  title: string;
  detail: string;
  /** Kemungkinan penyebab, urut dari yang paling umum. Bukan kesimpulan. */
  causes: string[];
};

const total = (p: Performance) => Object.values(p.status).reduce((a, b) => a + b, 0);
const share = (p: Performance, ...codes: string[]) => {
  const t = total(p);

  return t > 0 ? codes.reduce((a, c) => a + (p.status[c] ?? 0), 0) / t : 0;
};
const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

/** Minimum data supaya perbandingan berarti. Di bawahnya tidak ada sinyal, agar tidak menebak dari sedikit sampel. */
export const MIN_QUERIES = 100;
export const MIN_BASELINE_QUERIES = 500;

/**
 * Membandingkan periode sekarang dengan baseline sederhana (periode lebih panjang dari data yang sama).
 * Ambang tetap dan terlihat: tidak ada skor tersembunyi.
 */
export const detectSignals = (current: Performance, baseline: Performance): Signal[] => {
  if (current.queries < MIN_QUERIES || baseline.queries < MIN_BASELINE_QUERIES) return [];

  const out: Signal[] = [];

  const nx = share(current, 'NXDOMAIN');
  const nxBase = Math.max(share(baseline, 'NXDOMAIN'), 0.02);
  if (total(current) >= MIN_QUERIES && nx >= 0.1 && nx >= 3 * nxBase) {
    out.push({
      id: 'nxdomain',
      title: 'NXDOMAIN share is much higher than usual',
      detail: `${pct(nx)} of responses now, against ${pct(share(baseline, 'NXDOMAIN'))} over the longer period.`,
      causes: [
        'A device or app repeatedly asking for names that do not exist (typos, expired services, bad search suffix).',
        'Software probing many random names, which can also be a sign of malware, but is not proof of it.',
        'An upstream or network problem that makes lookups fail.',
      ],
    });
  }

  if (baseline.qps_avg > 0 && current.qps_avg >= 3 * baseline.qps_avg) {
    out.push({
      id: 'rate',
      title: 'Query rate is much higher than usual',
      detail: `${current.qps_avg.toFixed(2)} queries/s now, against ${baseline.qps_avg.toFixed(2)} on average over the longer period.`,
      causes: [
        'A device that just woke up, updated, or started a sync.',
        'One client sending the same query repeatedly (check the query log by client).',
        'A new device on the network.',
      ],
    });
  }

  if (current.resolved.p95 >= 100 && baseline.resolved.p95 > 0 && current.resolved.p95 >= 3 * baseline.resolved.p95) {
    out.push({
      id: 'latency',
      title: 'Slow lookups (p95) are much slower than usual',
      detail: `p95 is ${current.resolved.p95.toFixed(0)} ms now, against ${baseline.resolved.p95.toFixed(0)} ms over the longer period.`,
      causes: ['A slow or overloaded upstream resolver.', 'Network congestion or packet loss on the link.', 'A cold cache after a restart.'],
    });
  }

  const fail = share(current, 'SERVFAIL', 'REFUSED', 'NONE');
  if (total(current) >= MIN_QUERIES && fail >= 0.05) {
    out.push({
      id: 'failures',
      title: 'Many lookups are failing',
      detail: `${pct(fail)} of responses are SERVFAIL, REFUSED, or missing.`,
      causes: ['An unreachable or misconfigured upstream.', 'DNSSEC validation failures for some domains.', 'Timeouts to a resolver.'],
    });
  }

  return out;
};
