/** Ringkasan teks sebuah deret untuk pembaca layar: grafik SVG sendiri disembunyikan dari aksesibilitas. */
export const describeSeries = (name: string, values: number[], unit = ''): string => {
  if (values.length === 0) return `${name}: no data.`;
  const f = (v: number) => `${Math.round(v * 10) / 10}${unit}`;
  const peak = Math.max(...values);
  const low = Math.min(...values);
  return `${name}: latest ${f(values[values.length - 1])}, peak ${f(peak)}, lowest ${f(low)} over ${values.length} samples.`;
};
