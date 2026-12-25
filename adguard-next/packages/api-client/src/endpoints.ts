import { request, post, put } from './client';
import type {
  Packet,
  AnomaliesResp,
  CompareResp,
  ConfigImpact,
  PolicyProfile,
  ResolverDiagnostics,
  Snapshot,
  UpstreamReport,
  Clients,
  Client,
  DnsConfig,
  FilterStatus,
  Filter,
  InitialConfiguration,
  InstallAddresses,
  QueryLog,
  QueryLogConfig,
  ServerStatus,
  StatsConfig,
  Stats,
  TlsConfig,
  RewriteEntry,
  RewriteSettings,
  BlockedServicesAll,
  SafeSearchConfig,
  ParentalStatus,
  DhcpStatus,
  WarpStatus,
  WarpSplitHosts,
  WarpTunnel,
  PrivacySystem,
  SluiceResources,
  SnowflakeStatus,
  IblockClient,
  IblockEvent,
  SiteCheckResult,
  TrafficResp,
  PrivacyReport,
  GeneratedCert,
  AppTrafficResp,
  SpeedtestResult,
  SpeedtestState,
  ActivitySummary,
  ActivityService,
  ActivityEntry,
  ActivityCountry,
  RuleImpact,
  LookupResponse,
  ActivityPrivacy,
  RuleTestResponse,
  CheckHostResponse,
  DomainContext,
  Performance,
} from './types';

/** Fungsi per endpoint. Nama mengikuti operationId di openapi.yaml. */
export const api = {
  // Sesi dan status
  status: () => request<ServerStatus>('/status'),
  login: (name: string, password: string) => post<void>('/login', { name, password }),
  // Spesifikasi: GET /logout (302), bukan POST.
  logout: () => request<void>('/logout'),
  setProtection: (enabled: boolean, durationMs = 0) => post<void>('/protection', { enabled, duration: durationMs }),

  // Instalasi
  installAddresses: () => request<InstallAddresses>('/install/get_addresses'),
  installConfigure: (body: InitialConfiguration) => post<void>('/install/configure', body),

  // Statistik dan log
  stats: (recentMs?: number) => request<Stats>(recentMs ? `/stats?recent=${recentMs}` : '/stats'),
  queryLog: (params: { limit?: number; search?: string; older_than?: string; response_status?: string } = {}) => {
    const q = new URLSearchParams();
    if (params.limit) q.set('limit', String(params.limit));
    if (params.search) q.set('search', params.search);
    if (params.older_than) q.set('older_than', params.older_than);
    if (params.response_status) q.set('response_status', params.response_status);
    const qs = q.toString();
    return request<QueryLog>(`/querylog${qs ? `?${qs}` : ''}`);
  },
  queryLogClear: () => post<void>('/querylog_clear'),
  queryLogConfig: () => request<QueryLogConfig>('/querylog/config'),
  queryLogConfigUpdate: (cfg: QueryLogConfig) => put<void>('/querylog/config/update', cfg),
  statsConfig: () => request<StatsConfig>('/stats/config'),
  statsConfigUpdate: (cfg: StatsConfig) => put<void>('/stats/config/update', cfg),

  // Filter
  filteringStatus: () => request<FilterStatus>('/filtering/status'),
  /** Menambah daftar filter. whitelist = true untuk allowlist. */
  filterAdd: (name: string, url: string, whitelist = false) =>
    post<void>('/filtering/add_url', { name, url, whitelist }),
  filterRemove: (url: string, whitelist = false) =>
    post<void>('/filtering/remove_url', { url, whitelist }),
  /** Memperbarui semua daftar filter. Mengembalikan jumlah yang diperbarui. */
  filterRefresh: () => post<{ updated: number }>('/filtering/refresh', { whitelist: false }),
  filterSetUrl: (filter: Filter, enabled: boolean, whitelist = false) =>
    post<void>('/filtering/set_url', {
      url: filter.url,
      whitelist,
      data: { enabled, name: filter.name, url: filter.url },
    }),
  /** Mengganti seluruh aturan kustom. Daftar baru menggantikan daftar lama. */
  filteringSetRules: (rules: string[]) => post<void>('/filtering/set_rules', { rules }),

  // Diagnostik resolver dan upstream
  resolverDiagnose: (upstream: string) => post<ResolverDiagnostics>('/diagnostics/resolver', { upstream }),
  upstreamDiagnose: (upstream: string, attempts: number) =>
    post<UpstreamReport>('/diagnostics/upstream', { upstream, attempts }),
  upstreamHistory: () => request<UpstreamReport[]>('/diagnostics/upstream/history'),

  // Statistik: perbandingan periode dan anomali (recent dalam milidetik)
  statsCompare: (recentMs: number) => request<CompareResp>(`/stats/compare?recent=${recentMs}`),
  anomalies: (recentMs: number) => request<AnomaliesResp>(`/anomalies?recent=${recentMs}`),

  // Config: ekspor, snapshot, dan analisis dampak
  configExportUrl: '/control/config/export',
  snapshots: () => request<Snapshot[]>('/snapshots'),
  snapshotDiff: (from: string, to: string) =>
    request<ConfigImpact>(`/snapshots/diff?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
  snapshotRollback: (id: string) => post<{ restart_required: boolean }>('/snapshots/rollback', { id }),
  configImpact: (config: string) => post<ConfigImpact>('/config/impact', { config }),

  // Profil kebijakan
  profiles: () => request<PolicyProfile[]>('/profiles'),
  profileSave: (p: PolicyProfile) => post<void>('/profiles/save', p),
  profileDelete: (name: string) => post<void>('/profiles/delete', { name }),
  profilePreview: (profile: string, clients: string[]) =>
    post<ConfigImpact>('/profiles/preview', { profile, clients }),

  // Klien
  clients: () => request<Clients>('/clients'),
  clientUpdate: (name: string, data: Client) => post<void>('/clients/update', { name, data }),
  clientAdd: (client: Partial<Client> & { name: string; ids: string[] }) =>
    post<void>('/clients/add', { use_global_settings: true, ...client }),
  clientDelete: (name: string) => post<void>('/clients/delete', { name }),

  // DNS
  dnsInfo: () => request<DnsConfig>('/dns_info'),
  dnsConfigUpdate: (patch: Partial<DnsConfig>) => post<void>('/dns_config', patch),
  testUpstreams: (upstreams: string[]) => post<Record<string, string>>('/test_upstream_dns', upstreams),

  // Enkripsi: DoH di /dns-query lewat HTTPS, DoT, dan sertifikat
  tlsStatus: () => request<TlsConfig>('/tls/status'),
  tlsValidate: (cfg: TlsConfig) => post<TlsConfig>('/tls/validate', cfg),
  tlsConfigure: (cfg: TlsConfig) => post<TlsConfig>('/tls/configure', cfg),

  // DNS rewrites
  rewriteList: () => request<RewriteEntry[]>('/rewrite/list'),
  rewriteAdd: (entry: RewriteEntry) => post<void>('/rewrite/add', entry),
  rewriteDelete: (entry: RewriteEntry) => post<void>('/rewrite/delete', entry),
  /** Mengubah entri target menjadi update. Field yang tidak dikirim mempertahankan nilai lama. */
  rewriteUpdate: (target: RewriteEntry, update: RewriteEntry) => put<void>('/rewrite/update', { target, update }),
  rewriteSettings: () => request<RewriteSettings>('/rewrite/settings'),
  rewriteSettingsUpdate: (s: RewriteSettings) => put<void>('/rewrite/settings/update', s),

  // Layanan yang diblokir
  blockedServicesAll: () => request<BlockedServicesAll>('/blocked_services/all'),
  blockedServicesList: async () => (await request<{ ids: string[] | null }>('/blocked_services/get')).ids ?? [],
  /** Mengganti seluruh daftar layanan yang diblokir dengan ids. */
  blockedServicesSet: async (ids: string[]) => {
    // Jadwal tersimpan bersama daftarnya, jadi harus dikirim kembali.
    const { schedule } = await request<{ schedule?: unknown }>('/blocked_services/get');
    await put<void>('/blocked_services/update', { ids, schedule });
  },

  // Perlindungan tambahan
  safeSearchStatus: () => request<SafeSearchConfig>('/safesearch/status'),
  safeSearchSet: (on: boolean) => post<void>(on ? '/safesearch/enable' : '/safesearch/disable'),
  safeBrowsingStatus: () => request<{ enabled: boolean }>('/safebrowsing/status'),
  safeBrowsingSet: (on: boolean) => post<void>(on ? '/safebrowsing/enable' : '/safebrowsing/disable'),
  parentalStatus: () => request<ParentalStatus>('/parental/status'),
  parentalSet: (on: boolean) => post<void>(on ? '/parental/enable' : '/parental/disable'),

  // DHCP (hanya baca di UI saat ini)
  dhcpStatus: () => request<DhcpStatus>('/dhcp/status'),

  // WARP (jalur keluar): status dan kendali tunnel
  warpStatus: () => request<WarpStatus>('/warp/status'),
  warpConnect: () => post<WarpStatus>('/warp/connect'),
  warpAutoConnect: (enabled: boolean) => put<WarpStatus>('/warp/auto', { enabled }),
  /** Sambung ulang untuk ganti IP; `endpoint` (IP:PORT) opsional memaksa server tertentu. */
  warpRotate: (endpoint = '') => post<WarpStatus>('/warp/rotate', { endpoint }),
  warpDisconnect: () => post<WarpStatus>('/warp/disconnect'),
  /** Putuskan WARP selama `minutes` menit, lalu sambungkan lagi otomatis. */
  warpPause: (minutes: number) => post<WarpStatus>('/warp/pause', { minutes }),

  // Split tunnel: hostname yang keluar langsung, tidak lewat WARP.
  warpSplitHosts: () => request<WarpSplitHosts>('/warp/split/hosts'),
  warpSplitHostAdd: (host: string) => post<WarpSplitHosts>('/warp/split/hosts/add', { host }),
  warpSplitHostRemove: (host: string) => post<WarpSplitHosts>('/warp/split/hosts/remove', { host }),
  warpSplitIPs: () => request<WarpSplitHosts>('/warp/split/ips'),
  warpSplitIPAdd: (host: string) => post<WarpSplitHosts>('/warp/split/ips/add', { host }),
  warpSplitIPRemove: (host: string) => post<WarpSplitHosts>('/warp/split/ips/remove', { host }),
  privacySystem: () => request<PrivacySystem>('/privacy/system'),
  sluiceResources: () => request<SluiceResources>('/sluice/resources'),
  snowflakeStatus: () => request<SnowflakeStatus>('/snowflake/status'),
  snowflakeSet: (c: { enabled: boolean; capacity: number }) => put<SnowflakeStatus>('/snowflake/config', c),
  iblockStats: () => request<IblockClient[]>('/iblock/stats'),
  iblockLog: () => request<IblockEvent[]>('/iblock/log'),
  iblockConfig: () => request<{ days: number }>('/iblock/config'),
  iblockConfigSet: (days: number) => put<{ days: number }>('/iblock/config/set', { days }),
  siteCheck: (domain: string) => post<SiteCheckResult>('/sitecheck', { domain }),
  iblockClear: () => post<IblockClient[]>('/iblock/clear'),
  warpTunnel: () => request<WarpTunnel>('/warp/tunnel'),
  warpTunnelSet: (t: Partial<WarpTunnel>) => put<WarpTunnel>('/warp/tunnel/set', t),

  // Trafik: kecepatan dan riwayat (sampler di server, 5 detik)
  queryPacket: (time: string, which: 'answer' | 'original') =>
    request<Packet>(`/querylog/packet?time=${encodeURIComponent(time)}&which=${which}`),
  traffic: () => request<TrafficResp>('/traffic'),
  tempAllow: (domain: string, minutes: number) => post<void>('/filtering/temp_allow', { domain, minutes }),
  listImpact: (url: string) => post<RuleImpact>('/filtering/list_impact', { url }),
  privacyReport: () => request<PrivacyReport>('/privacy/report'),
  tlsGenerate: (serverName: string) => post<GeneratedCert>('/tls/generate', { server_name: serverName }),
  trafficApps: () => request<AppTrafficResp>('/traffic/apps'),

  // Speed test berkala (nonaktif secara default)
  speedtest: () => request<SpeedtestState>('/speedtest'),
  speedtestConfig: (enabled: boolean, intervalMinutes: number) =>
    put<SpeedtestState>('/speedtest/config', { enabled, interval_minutes: intervalMinutes }),
  speedtestRun: () => post<SpeedtestResult>('/speedtest/run'),

  // Aktivitas: ringkasan, layanan, dan entri detail (30 hari terakhir)
  activitySummary: () => request<ActivitySummary>('/activity/summary'),
  /** Hanya bertanya ke resolver; tidak mengubah konfigurasi. */
  lookup: (name: string, qtypes: string[], upstreams: string[]) =>
    post<LookupResponse>('/diagnostics/lookup', { name, qtypes, upstreams }),
  /** Menguji aturan usulan terhadap host; tidak menyimpan apa pun. */
  testRules: (rules: string[], hosts: string[]) => post<RuleTestResponse>('/filtering/test_rules', { rules, hosts }),
  /** Memeriksa host terhadap filter yang sedang aktif. */
  checkHost: (name: string) => request<CheckHostResponse>(`/filtering/check_host?name=${encodeURIComponent(name)}`),
  activityPrivacy: () => request<ActivityPrivacy>('/activity/privacy'),
  setKeepAggregates: (keep: boolean) => put<void>('/activity/privacy/update', { keep_aggregates: keep }),
  /** entries = hanya entri mentah; all = entri dan total. */
  deleteActivity: (scope: 'entries' | 'all') => post<void>('/activity/delete', { scope }),
  anonymizeActivity: () => post<{ changed: number }>('/activity/anonymize'),
  ruleImpact: (rules: string[]) => post<RuleImpact>('/filtering/impact', { rules }),
  domainContext: (name: string) => request<DomainContext>(`/activity/domain?name=${encodeURIComponent(name)}`),
  performance: (seconds: number) => request<Performance>(`/performance?seconds=${seconds}`),
  activityCountries: () => request<ActivityCountry[]>('/activity/countries'),
  activityServices: () => request<ActivityService[]>('/activity/services'),
  activityEntries: (service?: string, limit = 100, before?: number) => {
    const q = new URLSearchParams();
    if (service) q.set('service', service);
    q.set('limit', String(limit));
    if (before) q.set('before', String(before));
    return request<ActivityEntry[]>(`/activity/entries?${q.toString()}`);
  },
};
