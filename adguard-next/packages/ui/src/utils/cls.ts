/** Gabungkan nama class, lewati nilai falsy. */
export const cls = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(' ');
