export type HexCell = { hex: string; ascii: string; selected: boolean };
export type HexRow = { offset: string; cells: HexCell[] };

export const fromBase64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Baris hex dump 16 byte. `sel` = [mulai, akhir) untuk disorot. */
export const hexRows = (bytes: Uint8Array, sel: readonly [number, number] | null): HexRow[] => {
  const rows: HexRow[] = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const cells: HexCell[] = [];
    for (let j = i; j < Math.min(i + 16, bytes.length); j++) {
      const b = bytes[j];
      cells.push({
        hex: b.toString(16).padStart(2, '0'),
        ascii: b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.',
        selected: !!sel && j >= sel[0] && j < sel[1],
      });
    }
    rows.push({ offset: i.toString(16).padStart(4, '0'), cells });
  }

  return rows;
};

/** Teks hex dump untuk disalin. */
export const hexText = (bytes: Uint8Array): string =>
  hexRows(bytes, null)
    .map((r) => `${r.offset}  ${r.cells.map((c) => c.hex).join(' ').padEnd(47)}  ${r.cells.map((c) => c.ascii).join('')}`)
    .join('\n');
