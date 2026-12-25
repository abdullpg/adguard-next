import { createSignal } from 'solid-js';
import { api } from '@adguard/api-client';
import { createPolledResource } from '../../app/poll';

const rule = (domain: string) => `||${domain}^`;

/** Blokir domain lewat aturan DNS milik pengguna, jadi berlaku untuk semua perangkat. */
export const useDomainBlock = () => {
  const [filtering, { mutate: setFiltering }] = createPolledResource(() => api.filteringStatus(), 30000);
  const [armed, setArmed] = createSignal('');
  const [note, setNote] = createSignal('');
  const isBlocked = (domain: string) => !!filtering()?.user_rules?.includes(rule(domain));

  const toggle = async (domain: string) => {
    const blocked = isBlocked(domain);
    // Memblokir butuh klik kedua; membuka blokir tidak.
    if (!blocked && armed() !== domain) {
      setArmed(domain);
      setTimeout(() => setArmed((a) => (a === domain ? '' : a)), 4000);

      return;
    }
    setArmed('');
    setNote('');
    try {
      // Dibaca ulang dulu, supaya aturan yang baru ditambah di tempat lain tidak tertimpa.
      const current = await api.filteringStatus();
      const rules = (current.user_rules ?? []).filter((r) => r !== rule(domain));
      await api.filteringSetRules(blocked ? rules : [...rules, rule(domain)]);
      setFiltering(await api.filteringStatus());
      setNote(blocked ? `${domain} is allowed again.` : `${domain} is blocked for every device that uses Sluice.`);
    } catch {
      setNote(`Could not change the rule for ${domain}.`);
    }
  };

  const label = (domain: string) => (isBlocked(domain) ? 'Unblock' : armed() === domain ? 'Click again' : 'Block');

  return { ready: () => !!filtering(), label, toggle, note };
};
