import { describe, expect, it } from 'vitest';
import { fromBase64, hexRows, hexText } from './packet';

describe('packet hex view', () => {
  const bytes = Uint8Array.from({ length: 20 }, (_, i) => 0x41 + i);

  it('splits into rows of 16 and highlights the range', () => {
    const rows = hexRows(bytes, [14, 18]);
    expect(rows).toHaveLength(2);
    expect(rows[0].offset).toBe('0000');
    expect(rows[1].offset).toBe('0010');
    expect(rows[0].cells.filter((c) => c.selected)).toHaveLength(2);
    expect(rows[1].cells.filter((c) => c.selected)).toHaveLength(2);
  });

  it('shows dots for unprintable bytes', () => {
    expect(hexRows(Uint8Array.of(0, 0x41), null)[0].cells.map((c) => c.ascii).join('')).toBe('.A');
  });

  it('decodes base64 and renders copyable text', () => {
    expect(Array.from(fromBase64('QUI='))).toEqual([0x41, 0x42]);
    expect(hexText(Uint8Array.of(0x41, 0x42))).toContain('41 42');
  });
});
