import { describe, expect, it } from 'vitest';

// Banner.tsx importa CSS/komponen; fungsi nada diuji dengan menyalin logikanya lewat modul murni.
const src = (await import('node:fs')).readFileSync(new URL('./Banner.tsx', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('export const toneOf'), src.indexOf('/** Pesan status di area konten'));
// eslint-disable-next-line no-new-func
const toneOf = new Function(`${body.replace('export const toneOf = (message: string): BannerTone =>', 'return (message) =>')}`)() as (m: string) => string;

describe('banner tone', () => {
  it('reads failures as errors', () => {
    for (const m of ['Could not load clients.', 'Cannot reach the server. Check your network connection.', 'Failed to save']) expect(toneOf(m), m).toBe('error');
  });
  it('reads confirmations as success', () => {
    for (const m of ['Saved 2 rules.', 'Deleted all activity entries.', 'Masked the client address of 3 stored entries.', 'Blocked services updated.', 'DNS settings applied.', 'Rolled back.']) expect(toneOf(m), m).toBe('success');
  });
  it('keeps loading and notes neutral', () => {
    for (const m of ['Loading traffic…', 'Every tool here only asks questions or tests.', 'Read only. Changing DHCP settings here is not available yet.']) expect(toneOf(m), m).toBe('info');
  });
});
