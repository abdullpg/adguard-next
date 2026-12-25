/**
 * Daftar tujuan navigasi, dikelompokkan per topik. Urutan di sini adalah urutan tampil.
 * `id` adalah deep link (#/<id>) dan tidak boleh berubah; label dan grup boleh.
 */
export type Destination = {
  id: string;
  label: string;
  icon: string;
  group: GroupId;
  /** Halaman ini jadi tab di dalam menu `parent`, bukan item menu sendiri. */
  parent?: string;
  /** Nama menu dan judul halaman untuk menu yang punya tab. */
  menu?: string;
  /** Nama pendek di baris tab. */
  tab?: string;
  /** Tampil di bottom bar (layar sempit). Sisanya dijangkau lewat command palette. */
  bar?: boolean;
  /** Kata tambahan untuk pencarian di command palette. */
  keywords?: string;
  /** Penjelasan singkat untuk tooltip. */
  hint?: string;
};

export type GroupId = 'overview' | 'protection' | 'network' | 'system';

export const GROUPS: { id: GroupId; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'protection', label: 'Protection' },
  { id: 'network', label: 'Network' },
  { id: 'system', label: 'System' },
];

export const DESTINATIONS: Destination[] = [
  { id: 'dashboard', hint: 'Live protection status, totals and the 24 hour timeline', label: 'Dashboard', icon: 'dashboard', group: 'overview', bar: true, keywords: 'home overview status' },
  { id: 'query-log', hint: 'Every DNS request, live', label: 'Query log', icon: 'receipt_long', group: 'overview', bar: true, keywords: 'dns requests history live' },
  { id: 'traffic', hint: 'Network and WARP throughput', label: 'Traffic', icon: 'swap_vert', group: 'overview', keywords: 'bandwidth warp' },
  { id: 'statistics', hint: 'Top domains, clients and services', label: 'DNS analytics', icon: 'bar_chart', group: 'overview', keywords: 'statistics top domains', menu: 'Analytics', tab: 'DNS' },
  { id: 'performance', hint: 'Latency percentiles, cache, failures and unusual patterns', label: 'DNS performance', icon: 'monitoring', group: 'overview', keywords: 'latency p95 p99 cache nxdomain servfail qps cpu memory anomaly', parent: 'statistics', tab: 'Performance' },
  { id: 'insights', hint: 'Unusual domains and period comparison', label: 'Insights', icon: 'insights', group: 'overview', keywords: 'anomaly unusual compare', parent: 'statistics', tab: 'Insights' },
  { id: 'iblock', hint: 'What the iBlock browser extension blocked', label: 'iBlock analytics', icon: 'shield', group: 'overview', keywords: 'browser extension ublock', parent: 'statistics', tab: 'Browser' },

  { id: 'filters', hint: 'Blocklists, custom rules and DNS rewrites', label: 'Filtering & rules', icon: 'shield', group: 'protection', bar: true, keywords: 'blocklist rewrite custom rules allowlist', menu: 'Filtering', tab: 'Lists & rules' },
  { id: 'blocked', hint: 'Block whole apps and services', label: 'Blocked services', icon: 'block', group: 'protection', keywords: 'apps social', parent: 'filters', tab: 'Blocked services' },
  { id: 'privacy', hint: 'Protection status, application scores and weekly report', label: 'Privacy', icon: 'verified_user', group: 'protection', keywords: 'leak snowflake tor ublock warp dns' },
  { id: 'clients', hint: 'Devices that use this DNS server', label: 'Clients', icon: 'devices', group: 'protection', bar: true, keywords: 'devices hosts', menu: 'Devices', tab: 'Clients' },
  { id: 'profiles', hint: 'Policies you can apply to groups of devices', label: 'Groups & profiles', icon: 'family_restroom', group: 'protection', keywords: 'policy parental', parent: 'clients', tab: 'Groups & profiles' },

  { id: 'dns', hint: 'Upstream servers, cache and DNS options', label: 'DNS & upstreams', icon: 'dns', group: 'network', keywords: 'upstream resolver cache', menu: 'DNS settings', tab: 'Upstreams & cache' },
  { id: 'encryption', hint: 'HTTPS, DNS-over-TLS and certificates', label: 'Encryption', icon: 'lock', group: 'network', keywords: 'tls https certificate doh dot', parent: 'dns', tab: 'Encryption' },
  { id: 'dhcp', hint: 'Address leases on your network', label: 'DHCP', icon: 'router', group: 'network', keywords: 'lease', parent: 'dns', tab: 'DHCP' },
  { id: 'warp', hint: 'Cloudflare WARP tunnel status, controls and health', label: 'WARP', icon: 'public', group: 'network', keywords: 'cloudflare tunnel vpn latency loss' },

  { id: 'command-center', hint: 'Look up A, AAAA and CNAME, compare resolvers, test rules and trace failures', label: 'DNS command center', icon: 'terminal', group: 'system', keywords: 'dig lookup nslookup compare resolver test rule trace error', menu: 'DNS tools', tab: 'Lookup & rules' },
  { id: 'diagnostics', hint: 'Upstream latency and resolver checks', label: 'Diagnostics', icon: 'stethoscope', group: 'system', keywords: 'health test latency', parent: 'command-center', tab: 'Resolver checks' },
  { id: 'config', hint: 'Export, snapshots and rollback', label: 'Config & backup', icon: 'settings_backup_restore', group: 'system', keywords: 'snapshot rollback export history' },
];

export const findDestination = (id: string) => DESTINATIONS.find((d) => d.id === id);

/** Item menu yang memuat halaman `id`: induknya, atau halaman itu sendiri. */
export const menuOf = (id: string) => {
  const d = findDestination(id);

  return d?.parent ? findDestination(d.parent) : d;
};

/** Halaman-halaman dalam satu menu, sebagai tab. Kosong bila menunya hanya satu halaman. */
export const tabsOf = (id: string) => {
  const root = menuOf(id)?.id;
  const tabs = DESTINATIONS.filter((d) => d.id === root || (root !== undefined && d.parent === root));

  return tabs.length > 1 ? tabs.map((d) => ({ id: d.id, label: d.tab ?? d.label })) : [];
};

/** Jejak "Grup > Halaman" untuk header halaman. Kosong bila rute tidak dikenal. */
export const breadcrumb = (id: string): string[] => {
  const d = findDestination(id);
  if (!d) return [];
  return [GROUPS.find((g) => g.id === d.group)!.label, d.label];
};
