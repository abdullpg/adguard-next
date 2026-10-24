import type { QueryLogItem, ResultRule } from '@adguard/api-client';

export type QueryStatus = 'blocked' | 'allowed' | 'cached';

/** Bentuk baris untuk tabel, diturunkan dari QueryLogItem API. */
export type QueryRow = {
  id: string;
  time: string;
  client: string;
  domain: string;
  type: string;
  answer: string;
  status: QueryStatus;
  ms: number;
  /** Alasan mentah dari API, misalnya FilteredBlackList. */
  reason: string;
  /** Aturan yang cocok, kosong jika tidak ada. */
  rules: ResultRule[];
};

/** Alasan filtering yang berarti "diblokir" menurut FilteringReason di spesifikasi. */
export const BLOCK_REASON_SET = new Set<string>([
  'FilteredBlackList',
  'FilteredSafeBrowsing',
  'FilteredParental',
  'FilteredInvalid',
  'FilteredSafeSearch',
  'FilteredBlockedService',
]);

/** Label yang bisa dibaca orang untuk setiap alasan filtering. */
export const REASON_LABELS: Record<string, string> = {
  NotFilteredNotFound: 'No rule matched, passed to upstream',
  NotFilteredWhiteList: 'Allowed by an allow rule',
  NotFilteredError: 'Passed through after an error',
  FilteredBlackList: 'Blocked by a filter rule',
  FilteredSafeBrowsing: 'Blocked by Safe Browsing',
  FilteredParental: 'Blocked by parental control',
  FilteredInvalid: 'Blocked: invalid request',
  FilteredSafeSearch: 'Rewritten by Safe Search',
  FilteredBlockedService: 'Blocked service',
  Rewrite: 'Answered by a DNS rewrite',
  RewriteEtcHosts: 'Answered from the hosts file',
  RewriteRule: 'Answered by a rewrite rule',
};

export const toRow = (item: QueryLogItem): QueryRow => {
  const status: QueryStatus = BLOCK_REASON_SET.has(item.reason) ? 'blocked' : item.cached ? 'cached' : 'allowed';
  const first = item.answer?.[0];
  return {
    // Dari isinya sendiri, bukan posisi: posisi bergeser tiap ada entri live
    // baru, yang kalau dipakai sebagai id membuat SEMUA baris "berganti
    // identitas" setiap kali, menggagalkan diffing <For> dan membuat panel
    // detail yang terbuka tiba-tiba menunjuk baris lain.
    id: `${item.time}|${item.question.name}|${item.question.type}`,
    time: new Date(item.time).toLocaleTimeString(),
    client: item.client_info?.name || item.client,
    domain: item.question.name.replace(/\.$/, ''),
    type: item.question.type,
    answer: first?.value ?? first?.type ?? '—',
    status,
    ms: Number(item.elapsedMs) || 0,
    reason: item.reason,
    rules: item.rules ?? [],
  };
};

/** Aturan pertama yang cocok, atau undefined jika tidak ada. */
export const firstRuleText = (row: QueryRow): string | undefined => row.rules.find((r) => r.text)?.text;
