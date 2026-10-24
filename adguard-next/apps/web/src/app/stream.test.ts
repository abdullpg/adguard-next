import { describe, expect, it } from 'vitest';
import { parseTick } from './stream';

describe('parseTick', () => {
  it('accepts a tick and rejects junk', () => {
    expect(parseTick('{"t":1,"protection_enabled":true,"protection_disabled_ms":0,"rev":{"traffic":1,"activity":2}}')?.t).toBe(1);
    expect(parseTick('nope')).toBeNull();
    expect(parseTick('{"x":1}')).toBeNull();
    expect(parseTick('{"t":1}')).toBeNull();
  });
});
