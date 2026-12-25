/** Unduh baris sebagai berkas CSV. */
export const downloadCsv = (name: string, rows: (string | number)[][]) => {
  // Awalan petik mencegah spreadsheet menjalankan isi sel sebagai rumus.
  const cell = (v: string | number) => `"${String(v).replace(/^[=+@\t\r-]/, "'$&").replaceAll('"', '""')}"`;
  const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
};
