import type { CheckHostResponse, SiteCheckResult } from '@adguard/api-client';

export type Verdict = { title: string; detail: string; ok: boolean; action?: 'bypass' };

/** Menerjemahkan hasil cek menjadi satu kalimat penyebab dan langkah berikutnya. */
export const verdict = (filter: CheckHostResponse, site: SiteCheckResult, warp: boolean): Verdict => {
  if (filter.reason.startsWith('Filtered')) {
    return { ok: false, title: 'Blocked by your own Sluice', detail: filter.rules?.[0]?.text ? `Rule ${filter.rules[0].text}. Allow it in Filtering & rules.` : 'A protection setting blocks it.' };
  }
  if (site.block_page) return { ok: false, title: 'Blocked by the network operator', detail: warp ? 'A block page was returned even through WARP.' : 'A block page was returned. Turn WARP on.' };
  if (site.error.startsWith('DNS:')) return { ok: false, title: 'The name does not resolve', detail: 'Check the spelling. The domain may not exist.' };
  if (site.error) return { ok: false, title: 'No connection to the site', detail: warp ? 'The site may refuse WARP addresses, or be down.' : 'The network may be blocking it. Turn WARP on and check again.', action: warp ? 'bypass' : undefined };
  if (site.status === 403 || site.status === 451 || site.status === 429) {
    return { ok: false, title: 'The site refuses this address', detail: warp ? 'It may refuse WARP addresses. Automated checks are sometimes refused too.' : 'Automated checks are sometimes refused; try it in the browser.', action: warp ? 'bypass' : undefined };
  }

  return { ok: true, title: 'The site opens', detail: 'If it still fails in the browser, open iBlock and use "Site broken?".' };
};
