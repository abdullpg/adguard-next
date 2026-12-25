/** Sisa hari sampai sertifikat kedaluwarsa, atau null bila tidak ada sertifikat. */
export const certDaysLeft = (notAfter: string | undefined, now = Date.now()) => {
  if (!notAfter || notAfter.startsWith('0001-')) return null;

  return Math.floor((new Date(notAfter).getTime() - now) / 86_400_000);
};
