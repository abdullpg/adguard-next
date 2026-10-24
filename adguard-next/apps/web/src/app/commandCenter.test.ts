import { describe, expect, it } from 'vitest';
import { explainError, parseHosts, parseResolvers, validName } from './commandCenter';

describe('validName', () => {
  it('accepts host names, with or without trailing dot and in any case', () => {
    expect(validName('Example.org.')).toBe(true);
    expect(validName('a-b_c.d.example.org')).toBe(true);
  });
  it('rejects IPs, empties, bad labels and over-long names', () => {
    for (const bad of ['', '1.2.3.4', '::1', 'a..b', 'ex ample.org', 'x$y.org', 'a'.repeat(64) + '.org', ('a.'.repeat(130)) + 'org']) {
      expect(validName(bad), bad).toBe(false);
    }
  });
});

describe('parsing', () => {
  it('splits hosts on lines, commas and spaces, de-duplicated', () => {
    expect(parseHosts('A.com, b.com\nA.com  c.com.')).toEqual(['a.com', 'b.com', 'c.com']);
  });
  it('skips blank and comment lines in resolver lists', () => {
    expect(parseResolvers('1.1.1.1\n\n# note\n  tls://dns.example  ')).toEqual(['1.1.1.1', 'tls://dns.example']);
  });
});

describe('explainError', () => {
  it('has a plain explanation per class and a fallback', () => {
    expect(explainError('timeout')).toContain('in time');
    expect(explainError('whatever')).toContain('failed');
  });
});
