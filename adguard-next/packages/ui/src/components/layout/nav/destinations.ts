/**
 * Daftar tujuan navigasi, dikelompokkan per topik. Urutan di sini adalah urutan tampil.
 * `id` adalah deep link (#/<id>) dan tidak boleh berubah; label dan grup boleh.
 */
export type Destination = {
  id: string;
  label: string;
  icon: string;
  group: GroupId;
  /** Tampil di bottom bar (layar sempit). Sisanya dijangkau lewat command palette. */
  bar?: boolean;
  /** Kata tambahan untuk pencarian di command palette. */
  keywords?: string;
  /** Penjelasan singkat untuk tooltip. */
  hint?: string;
};

export type GroupId = 'overview' | 'protection' | 'devices' | 'observability' | 'network' | 'system';

export const GROUPS: { id: GroupId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'protection', label: 'Protection' },
  { id: 'devices', label: 'Devices' },
  { id: 'observability', label: 'Observability' },
  { id: 'network', label: 'Network services' },
  { id: 'system', label: 'System' },
];

export const DESTINATIONS: Destination[] = [
  { id: 'dashboard', hint: 'Live protection status, totals and the 24 hour timeline', label: 'Dashboard', icon: 'dashboard', group: 'overview', bar: true, keywords: 'home overview status' },
  { id: 'insights', hint: 'Unusual domains and period comparison', label: 'Insights', icon: 'insights', group: 'overview', keywords: 'anomaly unusual compare' },

  { id: 'filters', hint: 'Blocklists, custom rules and DNS rewrites', label: 'Filtering & rules', icon: 'shield', group: 'protection', bar: true, keywords: 'blocklist rewrite custom rules allowlist' },
  { id: 'blocked', hint: 'Block whole apps and services', label: 'Blocked services', icon: 'block', group: 'protection', keywords: 'apps social' },

  { id: 'privacy', hint: 'Leak check, Snowflake proxy and browser extension', label: 'Privacy', icon: 'verified_user', group: 'protection', keywords: 'leak snowflake tor ublock warp dns' },

  { id: 'clients', hint: 'Devices that use this DNS server', label: 'Clients', icon: 'devices', group: 'devices', bar: true, keywords: 'devices hosts' },
  { id: 'profiles', hint: 'Policies you can apply to groups of devices', label: 'Groups & profiles', icon: 'family_restroom', group: 'devices', keywords: 'policy parental' },

  { id: 'query-log', hint: 'Every DNS request, live', label: 'Query log', icon: 'receipt_long', group: 'observability', bar: true, keywords: 'dns requests history live' },
  { id: 'statistics', hint: 'Top domains, clients and services', label: 'DNS analytics', icon: 'bar_chart', group: 'observability', keywords: 'statistics top domains' },
  { id: 'iblock', hint: 'What the iBlock browser extension blocked', label: 'iBlock analytics', icon: 'shield', group: 'observability', keywords: 'browser extension ublock' },
  { id: 'performance', hint: 'Latency percentiles, cache, failures and unusual patterns', label: 'DNS performance', icon: 'monitoring', group: 'observability', keywords: 'latency p95 p99 cache nxdomain servfail qps cpu memory anomaly' },
  { id: 'traffic', hint: 'Network and WARP throughput', label: 'Traffic', icon: 'swap_vert', group: 'observability', keywords: 'bandwidth warp' },

  { id: 'dns', hint: 'Upstream servers, cache and DNS options', label: 'DNS & upstreams', icon: 'dns', group: 'network', keywords: 'upstream resolver cache' },
  { id: 'encryption', hint: 'HTTPS, DNS-over-TLS and certificates', label: 'Encryption', icon: 'lock', group: 'network', keywords: 'tls https certificate doh dot' },
  { id: 'warp', hint: 'Cloudflare WARP tunnel status, controls and health', label: 'WARP', icon: 'public', group: 'network', keywords: 'cloudflare tunnel vpn latency loss' },
  { id: 'dhcp', hint: 'Address leases on your network', label: 'DHCP', icon: 'router', group: 'network', keywords: 'lease' },

  { id: 'command-center', hint: 'Look up A, AAAA and CNAME, compare resolvers, test rules and trace failures', label: 'DNS command center', icon: 'terminal', group: 'system', keywords: 'dig lookup nslookup compare resolver test rule trace error' },
  { id: 'diagnostics', hint: 'Upstream latency and resolver checks', label: 'Diagnostics', icon: 'stethoscope', group: 'system', keywords: 'health test latency' },
  { id: 'config', hint: 'Export, snapshots and rollback', label: 'Config & backup', icon: 'settings_backup_restore', group: 'system', keywords: 'snapshot rollback export history' },
];

export const findDestination = (id: string) => DESTINATIONS.find((d) => d.id === id);

/** Jejak "Grup > Halaman" untuk header halaman. Kosong bila rute tidak dikenal. */
export const breadcrumb = (id: string): string[] => {
  const d = findDestination(id);
  if (!d) return [];
  return [GROUPS.find((g) => g.id === d.group)!.label, d.label];
};
