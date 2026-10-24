import { describe, expect, it } from 'vitest';

// router.ts menyentuh `location`/`window` saat dimuat; fungsi murni diuji lewat stub minimal.
(globalThis as any).location = { hash: '' };
(globalThis as any).window = { addEventListener() {} };
const { parseHash, buildHash, navDirection } = await import('./router');

describe('router hash', () => {
  it('parses plain routes and defaults to the dashboard', () => {
    expect(parseHash('#/query-log').id).toBe('query-log');
    expect(parseHash('').id).toBe('dashboard');
  });
  it('keeps deep links with query parameters out of the route id', () => {
    const r = parseHash('#/query-log?status=blocked&from=10&to=20');
    expect(r.id).toBe('query-log');
    expect(r.params.get('status')).toBe('blocked');
    expect(r.params.get('from')).toBe('10');
  });
  it('builds hashes and drops empty parameters', () => {
    expect(buildHash('statistics')).toBe('/statistics');
    expect(buildHash('query-log', { from: 1, to: 2, status: undefined, x: '' })).toBe('/query-log?from=1&to=2');
  });
});

describe('navDirection', () => {
  const ids = ['a', 'b', 'c'];

  it('goes down to a later page and up to an earlier one', () => {
    expect(navDirection('a', 'c', ids)).toBe('down');
    expect(navDirection('c', 'b', ids)).toBe('up');
  });

  it('has no direction for the same or an unknown page', () => {
    expect(navDirection('b', 'b', ids)).toBe('none');
    expect(navDirection('a', 'zzz', ids)).toBe('none');
  });
});
