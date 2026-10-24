/** Skor kekuatan sederhana 0–1: panjang dan variasi karakter. Bukan kebijakan keamanan final. */
export const passwordStrength = (value: string) => {
  let score = 0;
  if (value.length >= 8) score += 0.3;
  if (value.length >= 14) score += 0.2;
  if (/[a-z]/.test(value) && /[A-Z]/.test(value)) score += 0.2;
  if (/\d/.test(value)) score += 0.15;
  if (/[^A-Za-z0-9]/.test(value)) score += 0.15;
  const label = score < 0.4 ? 'Weak' : score < 0.75 ? 'Fair' : 'Strong';
  return { score: Math.min(1, score), label };
};
