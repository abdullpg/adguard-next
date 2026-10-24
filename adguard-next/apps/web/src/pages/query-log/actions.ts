import { api } from '@adguard/api-client';

/**
 * Hostname yang diizinkan: label LDH dipisah titik, 1–63 karakter per label,
 * total maksimal 253 karakter.  Ini mencegah karakter sintaks Adblock (|, ^, $,
 * spasi, dan lain-lain) masuk ke aturan yang dibuat.
 */
const HOSTNAME_RE = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/i;

/** Returns true if domain is a hostname that is safe to put into a rule. */
export const isValidHostname = (domain: string): boolean => HOSTNAME_RE.test(domain);

/** Aturan pemblokiran dan pengecualian untuk satu domain, dalam sintaks Adblock. */
export const blockRuleFor = (domain: string) => `||${domain}^`;
export const allowRuleFor = (domain: string) => `@@||${domain}^`;

export type RuleAction = 'block' | 'allow';

/**
 * Tambahkan aturan block atau allow untuk domain.  Aturan kebalikannya dihapus
 * dulu, supaya dua aturan yang bertentangan tidak pernah ada bersamaan.  Daftar
 * aturan diambil ulang dari server agar tidak menimpa perubahan lain.
 */
export const applyRuleAction = async (domain: string, action: RuleAction): Promise<string> => {
  if (!isValidHostname(domain)) {
    throw new Error(`invalid domain: ${domain}`);
  }

  const { user_rules } = await api.filteringStatus();
  const current = user_rules ?? [];

  const wanted = action === 'block' ? blockRuleFor(domain) : allowRuleFor(domain);
  const opposite = action === 'block' ? allowRuleFor(domain) : blockRuleFor(domain);

  if (current.includes(wanted) && !current.includes(opposite)) {
    return 'Rule already exists.';
  }

  const next = [...current.filter((r) => r !== opposite && r !== wanted), wanted];
  await api.filteringSetRules(next);

  return action === 'block' ? `${domain} is now blocked.` : `${domain} is now allowed.`;
};
