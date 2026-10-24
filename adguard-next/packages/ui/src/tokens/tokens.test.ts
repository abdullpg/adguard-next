import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');

/** Mengambil isi blok `selector { ... }` pertama yang cocok persis. */
const block = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`blok tidak ditemukan: ${selector}`);
  return css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
};

const vars = (body: string) =>
  Object.fromEntries([...body.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1], m[2]]));

const light = vars(block(':root'));
const dark = vars(block(":root[data-theme='dark']"));
// Dark via prefers-color-scheme harus identik dengan data-theme="dark".
const darkMedia = vars(block(":root:not([data-theme='light'])"));

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** [teks, latar] yang dipakai komponen. Teks butuh 4.5:1 (AA). */
const TEXT_PAIRS: [string, string][] = [
  ['on-surface', 'surface'],
  ['on-surface', 'surface-container'],
  ['on-surface', 'surface-container-lowest'],
  ['on-surface-variant', 'surface'],
  ['on-surface-variant', 'surface-container'],
  ['on-surface-variant', 'surface-container-highest'],
  ['on-surface', 'surface-container-low'],
  ['on-surface-variant', 'surface-container-low'],
  ['on-surface-variant', 'surface-container-lowest'],
  ['primary', 'surface-container-low'],
  ['primary', 'surface-container-high'],
  ['primary', 'surface'],
  ['primary', 'surface-container-lowest'],
  ['on-primary', 'primary'],
  ['on-primary-container', 'primary-container'],
  ['on-secondary-container', 'secondary-container'],
  ['on-success', 'success'],
  ['on-success-container', 'success-container'],
  ['success', 'surface'],
  ['on-warning', 'warning'],
  ['on-warning-container', 'warning-container'],
  ['warning', 'surface'],
  ['on-error', 'error'],
  ['on-error-container', 'error-container'],
  ['error', 'surface'],
];

describe.each([
  ['light', light],
  ['dark', dark],
])('%s theme contrast (WCAG AA)', (_name, t) => {
  it.each(TEXT_PAIRS)('%s on %s >= 4.5:1', (fg, bg) => {
    expect(ratio(t[fg], t[bg]), `${fg} ${t[fg]} on ${bg} ${t[bg]}`).toBeGreaterThanOrEqual(4.5);
  });

  it('outline (control borders) >= 3:1 on surface', () => {
    expect(ratio(t.outline, t.surface)).toBeGreaterThanOrEqual(3);
  });
});

it('prefers-color-scheme dark block matches data-theme="dark"', () => {
  for (const [k, v] of Object.entries(darkMedia)) expect(dark[k], k).toBe(v);
});

it('light theme uses the product palette', () => {
  expect(light).toMatchObject({
    primary: '#2456a6',
    'primary-container': '#d9e7ff',
    surface: '#f7f8fc',
    'surface-container': '#eef1f6',
    'on-surface': '#191c20',
    'on-surface-variant': '#5f6368',
    success: '#217346',
    warning: '#9a5b00',
    error: '#ba1a1a',
  });
});
