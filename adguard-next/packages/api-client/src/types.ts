// Subset tipe dari openapi/openapi.yaml (AdGuard Home /control API).
// Hanya field yang dipakai UI. Sumber kebenaran tetap spesifikasi.

export type ServerStatus = {
  version: string;
  running: boolean;
  protection_enabled: boolean;
  protection_disabled_duration: number;
  dns_addresses: string[];
  dns_port: number;
  http_port: number;
  dhcp_available?: boolean;
  start_time?: number;
};

/** Entri top-N: objek dengan satu kunci (domain/klien/upstream) dan nilai hitungan. */
export type TopEntry = Record<string, number>;

export type Stats = {
  time_units: 'hours' | 'days';
  num_dns_queries: number;
  num_blocked_filtering: number;
  avg_processing_time: number;
  dns_queries: number[];
  /** Jumlah query yang diblokir per jam, sejajar dengan dns_queries. */
  blocked_filtering: number[];
  top_queried_domains: TopEntry[];
  top_clients: TopEntry[];
  top_blocked_domains: TopEntry[];
  top_upstreams_responses: TopEntry[];
  top_upstreams_avg_time: TopEntry[];
};

export type AppUsage = { rx: number; tx: number };

/** Trafik satu aplikasi di komputer yang menjalankan Sluice. */
export type AppTraffic = {
  name: string;
  path: string;
  rx_bps: number;
  tx_bps: number;
  today: AppUsage;
  week: AppUsage;
  conns: number;
};

export type AppConn = {
  app: string;
  proto: 'tcp' | 'udp';
  remote_ip: string;
  /** Kosong bila alamatnya tidak diresolusi lewat Sluice. */
  domain: string;
  remote_port: number;
  rx: number;
  tx: number;
  last_seen: number;
};

export type AppTrafficResp = {
  available: boolean;
  reason: string;
  apps: AppTraffic[];
  connections: AppConn[];
  /** Hanya hari ini. */
  domains: (AppUsage & { domain: string })[];
};

export type FilteringReason = string;

/** Aturan yang cocok dengan permintaan (ResultRule di spesifikasi). */
export type ResultRule = {
  text?: string;
  filter_list_id?: number;
};

export type PacketNode = { label: string; start: number; end: number; children?: PacketNode[] };
export type PacketExpert = { severity: 'chat' | 'note' | 'warning'; summary: string };
export type Packet = {
  time: string;
  source: 'answer' | 'original';
  has_original: boolean;
  length: number;
  /** Pesan DNS mentah, base64. */
  bytes: string;
  tree: PacketNode[];
  expert: PacketExpert[];
  upstream?: string;
  protocol: string;
  cached: boolean;
  elapsed_ms: number;
  ecs?: string;
};

export type QueryLogItem = {
  time: string;
  client: string;
  client_info?: { name: string };
  question: { name: string; type: string };
  answer?: { type: string; value?: string }[];
  reason: FilteringReason;
  rules?: ResultRule[];
  cached: boolean;
  /** Kode respons DNS (NOERROR, NXDOMAIN, SERVFAIL, ...). */
  status?: string;
  elapsedMs: string;
  upstream?: string;
};

export type QueryLog = { data: QueryLogItem[]; oldest: string };

export type ReportCount = { name: string; queries: number; blocked: number };
export type ReportWeek = { queries: number; blocked: number };

export type PrivacyReport = {
  week: ReportWeek;
  previous: ReportWeek;
  /** Tujuh hari, terlama dulu. */
  days: ReportWeek[];
  top_blocked: ReportCount[] | null;
  devices: ReportCount[] | null;
  apps: { name: string; score: number; domains: number; trackers: ReportCount[] | null }[] | null;
};

export type GeneratedCert = { certificate_path: string; private_key_path: string; ca_path: string };

export type Filter = {
  id: number;
  name: string;
  url: string;
  enabled: boolean;
  rules_count: number;
  last_updated?: string;
};

export type FilterStatus = {
  enabled: boolean;
  interval: number;
  filters: Filter[];
  whitelist_filters: Filter[] | null;
  user_rules: string[] | null;
};

export type Client = {
  name: string;
  ids: string[];
  filtering_enabled: boolean;
  /** Jadwal ketika filtering dipaksa menyala. Tidak ada jika tidak diatur. */
  filtering_schedule?: unknown;
  upstreams?: string[];
  use_global_settings?: boolean;
};

export type Clients = { clients: Client[] | null; auto_clients: { name: string; ip: string; source: string }[] | null };

export type DnsConfig = {
  upstream_dns: string[];
  upstream_mode: '' | 'load_balance' | 'parallel' | 'fastest_addr';
  bootstrap_dns?: string[];
  protection_enabled: boolean;
  dnssec_enabled: boolean;
  cache_enabled: boolean;
  cache_size: number;
  cache_optimistic?: boolean;
  edns_cs_enabled?: boolean;
  disable_ipv6?: boolean;
  cache_ttl_min?: number;
  cache_ttl_max?: number;
  fallback_dns?: string[] | null;
  blocking_mode?: string;
  upstream_timeout?: number;
};

export type QueryLogConfig = { enabled: boolean; interval: number; anonymize_client_ip: boolean };
export type StatsConfig = { enabled: boolean; interval: number };

export type InstallAddresses = {
  interfaces: Record<string, { ip_addresses: string[] }>;
  web_port: number;
  dns_port: number;
};

export type InitialConfiguration = {
  web: { ip: string; port: number };
  dns: { ip: string; port: number };
  username: string;
  password: string;
};

// Diagnostik resolver (POST /control/diagnostics/resolver).
export type ResolverCheckResult = {
  name: string;
  status: 'ok' | 'warn' | 'fail';
  detail: string;
};

export type ResolverDiagnostics = {
  upstream: string;
  checks: ResolverCheckResult[];
};

// Laporan diagnostik upstream berulang (POST /control/diagnostics/upstream).
export type UpstreamReport = {
  time: string;
  upstream: string;
  attempts: number;
  answered: number;
  failures: Record<string, number> | null;
  median_ms: number;
  p95_ms: number;
};

// Perbandingan periode statistik (GET /control/stats/compare).
export type CompareWindow = {
  dns_queries: number;
  blocked: number;
  block_rate_pct: number;
  avg_processing_time: number;
  top_blocked_domains: string[];
};

export type CompareResp = {
  current: CompareWindow;
  previous: CompareWindow;
  delta: {
    dns_queries_pct: number;
    blocked_pct: number;
    block_rate_points: number;
    new_blocked_domains: string[];
    gone_blocked_domains: string[];
  };
  note: string;
};

// Anomali (GET /control/anomalies).
export type Anomaly = {
  domain: string;
  kind: 'new_blocked' | 'dga_like';
  score: number;
  suggested_action: string;
};

export type AnomaliesResp = {
  anomalies: Anomaly[];
  note: string;
};

// Snapshot config (GET /control/snapshots).
export type Snapshot = {
  id: string;
  time: string;
  size: number;
};

// Hasil analisis dampak dan diff config (POST /control/config/impact,
// GET /control/snapshots/diff).
export type ConfigImpact = {
  valid: boolean;
  errors: string[];
  restart_required: boolean;
  clients: {
    added: string[];
    removed: string[];
    changed: { name: string; fields: string[] }[];
  };
  filters: { added: string[]; removed: string[]; toggled: string[] };
  user_rules: { before: number; after: number };
  dns: string[];
  mode: { before: string; after: string };
  note: string;
};

// Profil kebijakan (GET /control/profiles).
export type PolicyProfile = {
  name: string;
  filtering_enabled: boolean;
  filtering_schedule?: unknown;
};

// Enkripsi (DoH, DoT, HTTPS). Field validasi hanya ada setelah /tls/validate atau /tls/status.
export interface TlsConfig {
  enabled: boolean;
  server_name: string;
  force_https: boolean;
  port_https: number;
  port_dns_over_tls: number;
  port_dns_over_quic: number;
  port_dnscrypt: number;
  dnscrypt_config_file: string;
  certificate_chain: string;
  private_key: string;
  private_key_saved: boolean;
  certificate_path: string;
  private_key_path: string;
  serve_plain_dns?: boolean;
  valid_cert?: boolean;
  valid_chain?: boolean;
  valid_key?: boolean;
  valid_pair?: boolean;
  subject?: string;
  issuer?: string;
  not_before?: string;
  not_after?: string;
  dns_names?: string[];
  key_type?: string;
  warning_validation?: string;
}

// DNS rewrites: domain diarahkan ke answer (A, AAAA, atau CNAME).
export interface RewriteEntry {
  domain: string;
  answer: string;
  enabled?: boolean;
}

export interface RewriteSettings {
  enabled: boolean;
}

export interface BlockedService {
  id: string;
  name: string;
  icon_svg: string;
  rules: string[];
  group_id: string;
}

export interface ServiceGroup {
  id: string;
}

export interface BlockedServicesAll {
  blocked_services: BlockedService[];
  groups: ServiceGroup[];
}

export interface SafeSearchConfig {
  enabled: boolean;
  bing?: boolean;
  duckduckgo?: boolean;
  ecosia?: boolean;
  google?: boolean;
  pixabay?: boolean;
  yandex?: boolean;
  youtube?: boolean;
}

export interface ParentalStatus {
  enabled: boolean;
  sensitivity: number;
}

// DHCP: hanya bagian status yang dipakai UI saat ini.
export interface DhcpStatus {
  enabled: boolean;
  interface_name: string;
  v4: Record<string, unknown>;
  v6: Record<string, unknown>;
  leases: unknown[];
  static_leases: unknown[];
}

// WARP: status klien resmi Cloudflare yang dibaca dari warp-cli.
export interface WarpStatus {
  installed: boolean;
  connected: boolean;
  version: string;
  status: string;
  /** Alamat edge Cloudflare yang dipakai tunnel, kosong bila tidak tersambung. */
  endpoint: string;
  /** Alamat yang terlihat internet saat WARP aktif, kosong bila tidak terbaca. */
  exit_ip: string;
  paused_until: number;
  /** Sluice menyambungkan WARP sendiri saat start dan bila putus. */
  auto_connect: boolean;
}

/** Daftar hostname yang dikecualikan dari tunnel WARP (split tunnel). */
export interface WarpSplitHosts {
  hosts: string[];
}

// Trafik: kecepatan per interval dan total counter byte sejak interface dibuat.
export interface TrafficPoint {
  at: number;
  warp_rx_bps: number;
  warp_tx_bps: number;
  up_rx_bps: number;
  up_tx_bps: number;
}

export interface WarpPoint {
  at: number;
  latency_ms: number;
  loss_pct: number;
  colo: string;
  protocol: string;
  handshake: string;
}

export interface TrafficTotals {
  warp_rx: number;
  warp_tx: number;
  up_rx: number;
  up_tx: number;
}

export interface TrafficResp {
  uplink: string;
  warp_present: boolean;
  current: TrafficPoint;
  totals: TrafficTotals;
  warp: WarpPoint | null;
  history: TrafficPoint[];
  warp_history: WarpPoint[];
  alerts: string[];
}

// Speed test berkala: nonaktif secara default.
export interface SpeedtestResult {
  at: number;
  down_mbps: number;
  up_mbps: number;
  error?: string;
}

export interface SpeedtestState {
  enabled: boolean;
  interval_minutes: number;
  running: boolean;
  results: SpeedtestResult[];
}

// Aktivitas: pencatatan per kueri dikelompokkan per layanan, retensi 30 hari di server.
export interface ActivitySummary {
  requests: number;
  blocked: number;
  blocked_by_category: Record<string, number>;
  estimated_saved_bytes: number;
  avg_bytes_per_block: number;
  started_at: number;
  retention_days: number;
}

export interface ActivityService {
  service: string;
  group: string;
  requests: number;
  blocked: number;
  last_seen: number;
}

export interface ActivityPrivacy {
  entries: number;
  oldest: number;
  unmasked_clients: number;
  anonymize_at_ingest: boolean;
  retention_hours: number;
  keep_aggregates: boolean;
  aggregates_since: number;
  file_bytes: number;
  stores: { id: string; name: string; holds: string; retention: string }[];
  note: string;
}

export interface LookupAnswer {
  type: string;
  ttl: number;
  value: string;
}

export interface LookupResult {
  upstream: string;
  qtype: string;
  rcode?: string;
  answers: LookupAnswer[];
  elapsed_ms: number;
  /** timeout | refused | tls_error | error, kosong bila ada respons. */
  error?: string;
}

export interface LookupResponse {
  name: string;
  results: LookupResult[];
  comparison: { qtype: string; same: boolean; answered: number; note?: string }[];
}

export interface RuleTestResponse {
  valid: boolean;
  error?: string;
  hosts: { host: string; verdict: 'blocked' | 'allowed' | 'no_match'; rule?: string }[];
  note: string;
}

export interface CheckHostResponse {
  reason: string;
  rules?: { text: string; filter_list_id: number }[];
  service_name?: string;
  cname?: string;
  ip_addrs?: string[];
}

export interface ImpactDomain {
  domain: string;
  queries: number;
  clients: number;
}

export interface ImpactGroup {
  queries: number;
  domains: number;
  top: ImpactDomain[];
}

/** Hasil replay query terekam terhadap daftar aturan usulan (POST /filtering/impact). */
export interface RuleImpact {
  valid: boolean;
  error?: string;
  rules: number;
  sample: { queries: number; domains: number; since: number };
  newly_blocked: ImpactGroup;
  allowed_again: ImpactGroup;
  duplicates: string[];
  conflicts: string[];
  note: string;
}

export interface DomainContext {
  domain: string;
  queries: number;
  blocked: number;
  first_seen: number;
  last_seen: number;
  clients: { client: string; queries: number }[];
  rules: { rule: string; list_id: number; list_name: string; list_updated: number; queries: number }[];
  source: string;
}

export interface PerfLatency {
  samples: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
}

export interface Performance {
  window_seconds: number;
  queries: number;
  qps_avg: number;
  qps_peak: number;
  resolved: PerfLatency;
  uncached: PerfLatency;
  cache: { known: number; hits: number; ratio: number };
  status: Record<string, number>;
  timeline: { at: number; count: number; p95: number; errors: number }[];
  process: { heap_mb: number; rss_mb: number; goroutines: number; cpu_percent: number };
  note: string;
}

export interface ActivityCountry {
  /** Kode ISO 3166, dari alamat publik pertama pada jawaban DNS. */
  country: string;
  requests: number;
}

export interface ActivityEntry {
  at: number;
  domain: string;
  qtype?: string;
  client?: string;
  service?: string;
  group?: string;
  blocked: boolean;
  category?: string;
  elapsed_ms?: number;
}

/** Transport tunnel WARP. String kosong berarti bawaan klien. */
export type WarpTunnel = { protocol: string; masque: string };

export type PrivacySystem = {
  resolvers: string[];
  local: boolean;
  locked: boolean;
  adapter: string;
  browsers: { name: string; mode: string; ok: boolean }[];
  iblock_seen: number;
};

/** Proxy Snowflake di dalam Sluice. Hitungan sejak Sluice menyala. */
export type SluiceResources = {
  rss_bytes: number;
  peak_bytes: number;
  cpu_percent: number;
  skipped_rules: number;
};

export type SnowflakeStatus = {
  enabled: boolean;
  capacity: number;
  running: boolean;
  ready: boolean;
  nat_type: string;
  active: number;
  served: number;
  failed: number;
  down_bytes: number;
  up_bytes: number;
};

/** Satu salinan ekstensi iBlock yang sudah melapor. */
export type IblockClient = {
  name: string;
  user: string;
  last_seen: string;
  blocked: number;
  /** Blokir yang masih ada di riwayat; `top` dihitung dari sini. */
  recent: number;
  top: { domain: string; count: number }[];
  /** 24 jam terakhir, terlama dulu. */
  hourly: number[];
  /** 30 hari terakhir, terlama dulu. */
  daily: number[];
  /** Byte dan jumlah permintaan per hari, 30 hari, terlama dulu. */
  daily_bytes: number[];
  daily_requests: number[];
  /** Domain dengan unduhan terbesar. */
  top_bytes: { domain: string; requests: number; bytes: number }[];
};

/** Satu permintaan yang diblokir iBlock. `time` dalam milidetik Unix. */
export type IblockEvent = {
  time: number;
  host: string;
  type: string;
  site: string;
  rule: string;
  list: string;
  client: string;
};

/** Hasil membuka halaman depan sebuah domain dari mesin Sluice. */
export type SiteCheckResult = { addresses: string[]; final_url: string; error: string; status: number; block_page: boolean };
