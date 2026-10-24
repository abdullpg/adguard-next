import { DESTINATIONS, GROUPS } from '@adguard/ui/destinations';

/**
 * Perintah di command palette. Hanya fungsi bertipe yang didaftarkan di sini:
 * teks yang diketik pengguna tidak pernah dijalankan, hanya dicocokkan ke label.
 */
export type Command = {
  id: string;
  label: string;
  section: string;
  icon: string;
  keywords?: string;
  /** Mengubah keamanan/proteksi: palette meminta konfirmasi sebelum run(). */
  confirm?: string;
  run: () => void | Promise<void>;
};

export type CommandDeps = {
  navigate: (id: string) => void;
  openSettings: () => void;
  setTheme: (t: 'system' | 'light' | 'dark') => void;
  setDensity: (d: 'comfortable' | 'compact') => void;
  setProtection: (enabled: boolean, durationMs?: number) => Promise<void>;
};

export const PAUSE_MS = 30 * 60 * 1000;

export const buildCommands = (d: CommandDeps): Command[] => [
  ...DESTINATIONS.map((dest): Command => ({
    id: `go:${dest.id}`,
    label: dest.label,
    section: `Go to · ${GROUPS.find((g) => g.id === dest.group)!.label}`,
    icon: dest.icon,
    keywords: dest.keywords,
    run: () => d.navigate(dest.id),
  })),
  { id: 'settings', label: 'Open settings', section: 'Actions', icon: 'settings', keywords: 'preferences warp logs', run: d.openSettings },
  { id: 'theme:light', label: 'Theme: light', section: 'Appearance', icon: 'light_mode', run: () => d.setTheme('light') },
  { id: 'theme:dark', label: 'Theme: dark', section: 'Appearance', icon: 'dark_mode', run: () => d.setTheme('dark') },
  { id: 'theme:system', label: 'Theme: follow system', section: 'Appearance', icon: 'brightness_auto', run: () => d.setTheme('system') },
  { id: 'density:comfortable', label: 'Density: comfortable', section: 'Appearance', icon: 'density_medium', run: () => d.setDensity('comfortable') },
  { id: 'density:compact', label: 'Density: compact', section: 'Appearance', icon: 'density_small', run: () => d.setDensity('compact') },
  {
    id: 'protection:pause',
    label: 'Pause protection for 30 minutes',
    section: 'Protection',
    icon: 'pause_circle',
    keywords: 'disable filtering off',
    confirm: 'DNS filtering stops for all clients for 30 minutes, then resumes automatically.',
    run: () => d.setProtection(false, PAUSE_MS),
  },
  {
    id: 'protection:resume',
    label: 'Resume protection',
    section: 'Protection',
    icon: 'play_circle',
    keywords: 'enable filtering on',
    run: () => d.setProtection(true),
  },
];

/** Skor kecocokan: label diawali query > kata diawali query > substring > keywords. 0 = tidak cocok. */
const score = (c: Command, q: string) => {
  const label = c.label.toLowerCase();
  if (label.startsWith(q)) return 4;
  if (label.split(/[\s:&·-]+/).some((w) => w.startsWith(q))) return 3;
  if (label.includes(q)) return 2;
  if (c.keywords?.toLowerCase().includes(q)) return 1;
  return 0;
};

/** Semua kata query harus cocok. Urutan hasil stabil (urutan terdaftar) pada skor yang sama. */
export const filterCommands = (list: Command[], query: string): Command[] => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return list;
  return list
    .map((c, i) => ({ c, i, s: words.map((w) => score(c, w)) }))
    .filter((x) => x.s.every((n) => n > 0))
    .sort((a, b) => Math.min(...b.s) - Math.min(...a.s) || b.s[0] - a.s[0] || a.i - b.i)
    .map((x) => x.c);
};
