// Peta kecil akhiran domain ke pemiliknya, hanya untuk nama besar pengiklan dan
// pelacak. Domain lain masuk "Other". Tambahkan baris kalau ada yang sering muncul.
const COMPANIES: [string, string[]][] = [
  ['Google', ['google.com', 'googleapis.com', 'googlesyndication.com', 'googletagmanager.com', 'googletagservices.com', 'googleadservices.com', 'google-analytics.com', 'doubleclick.net', 'gstatic.com', 'youtube.com', 'googlevideo.com', 'adsystem.google', 'app-measurement.com']],
  ['Meta', ['facebook.com', 'facebook.net', 'instagram.com', 'fbcdn.net', 'whatsapp.net']],
  ['Microsoft', ['microsoft.com', 'clarity.ms', 'bing.com', 'msn.com', 'linkedin.com', 'licdn.com', 'azureedge.net']],
  ['Amazon', ['amazon-adsystem.com', 'amazonaws.com', 'cloudfront.net']],
  ['ByteDance', ['tiktok.com', 'tiktokv.com', 'byteoversea.com', 'ibytedtos.com']],
  ['X', ['twitter.com', 'ads-twitter.com', 't.co', 'x.com']],
  ['Yandex', ['yandex.ru', 'yandex.net']],
  ['Criteo', ['criteo.com', 'criteo.net']],
  ['Taboola', ['taboola.com']],
  ['Outbrain', ['outbrain.com']],
  ['Adobe', ['omtrdc.net', 'demdex.net', 'adobedtm.com']],
  ['Hotjar', ['hotjar.com', 'hotjar.io']],
  ['AppsFlyer', ['appsflyer.com', 'appsflyersdk.com']],
];

export const companyOf = (host: string) =>
  COMPANIES.find(([, domains]) => domains.some((d) => host === d || host.endsWith(`.${d}`)))?.[0] ?? 'Other';

/** Jumlah blokir per perusahaan, terbanyak dulu. */
export const byCompany = (hosts: string[]) => {
  const sum = new Map<string, number>();
  for (const h of hosts) sum.set(companyOf(h), (sum.get(companyOf(h)) ?? 0) + 1);

  return [...sum].sort((a, b) => b[1] - a[1]);
};
