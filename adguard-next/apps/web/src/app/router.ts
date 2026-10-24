import { createSignal } from 'solid-js';

/** Router hash sederhana: #/dashboard, #/query-log?status=blocked&from=...&to=... */
export const parseHash = (hash: string) => {
  const raw = hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');

  return { id: path || 'dashboard', params: new URLSearchParams(query) };
};

export const buildHash = (id: string, params?: Record<string, string | number | undefined>) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined && v !== '') q.set(k, String(v));
  const qs = q.toString();

  return `/${id}${qs ? `?${qs}` : ''}`;
};

const [state, setState] = createSignal(parseHash(location.hash));

let order: string[] = [];

/** Urutan halaman di navigasi; dipakai untuk arah transisi (turun = ke halaman yang lebih bawah). */
export const setRouteOrder = (ids: string[]) => {
  order = ids;
};

export const navDirection = (from: string, to: string, ids: readonly string[] = order): 'down' | 'up' | 'none' => {
  const a = ids.indexOf(from);
  const b = ids.indexOf(to);
  if (a < 0 || b < 0 || a === b) return 'none';

  return b > a ? 'down' : 'up';
};

/** Ganti halaman dengan transisi bila browser mendukung dan pengguna tidak meminta gerakan dikurangi. */
const apply = (hash: string) => {
  const next = parseHash(hash);
  const dir = navDirection(state().id, next.id);
  const doc = document as Document & { startViewTransition?: (update: () => void) => unknown };
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  if (dir === 'none' || !doc.startViewTransition || reduced) {
    setState(next);

    return;
  }

  document.documentElement.dataset.navDir = dir;
  doc.startViewTransition(() => setState(next));
};

window.addEventListener('hashchange', () => apply(location.hash));

/** Id halaman saja (tanpa query), supaya navigasi dan breadcrumb tidak terganggu parameter. */
export const currentRoute = () => state().id;
export const routeParams = () => state().params;

export const navigate = (id: string, params?: Record<string, string | number | undefined>) => {
  location.hash = buildHash(id, params);
};
