/** Logika murni Command Center: validasi masukan dan penjelasan galat. */

export const MAX_RESOLVERS = 4;
export const MAX_HOSTS = 20;

/** Nama host yang boleh ditanyakan: huruf kecil, angka, '-', '_' dan titik; bukan alamat IP. */
export const normalizeName = (s: string) => s.trim().toLowerCase().replace(/\.$/, '');

export const validName = (raw: string) => {
  const s = normalizeName(raw);
  if (!s || s.length > 253) return false;
  if (/^[\d.]+$/.test(s) || s.includes(':')) return false;

  return s.split('.').every((l) => /^[a-z0-9_-]{1,63}$/.test(l));
};

/** Satu host per baris atau dipisah koma/spasi; duplikat dibuang, urutan dijaga. */
export const parseHosts = (text: string) => [...new Set(text.split(/[\s,]+/).map(normalizeName).filter(Boolean))];

export const parseResolvers = (text: string) =>
  text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

export const ERROR_HELP: Record<string, string> = {
  timeout: 'No answer in time. The resolver may be down, blocked by a firewall, or too slow.',
  refused: 'The connection was refused. Check the address and port.',
  tls_error: 'The secure connection failed. Check the certificate and the server name.',
  error: 'The request failed. Check that the address is a valid resolver.',
};

export const explainError = (cls: string) => ERROR_HELP[cls] ?? ERROR_HELP.error;

export const PUBLIC_RESOLVERS = [
  { label: 'Cloudflare', value: '1.1.1.1' },
  { label: 'Quad9', value: '9.9.9.9' },
  { label: 'Google', value: '8.8.8.8' },
];
