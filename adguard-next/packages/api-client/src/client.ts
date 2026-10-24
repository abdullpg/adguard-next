/** Error HTTP dengan status code, supaya UI bisa membedakan 401 (belum login) dan lainnya. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const BASE = '/control';

let scope = new AbortController();
let scoped = true;

/** Batalkan semua GET yang masih berjalan dan mulai lingkup baru (dipanggil saat rute berganti). */
export const resetRequestScope = () => {
  scope.abort();
  scope = new AbortController();
};

/** Jalankan `fn` (yang harus memanggil request secara sinkron) tanpa ikut dibatalkan saat rute berganti. */
export const unscoped = <T>(fn: () => T): T => {
  scoped = false;
  try {
    return fn();
  } finally {
    scoped = true;
  }
};

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** Satu pintu untuk semua request. Cookie sesi ikut otomatis karena same-origin. */
export const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  // Hanya GET yang dibatalkan; perubahan (POST/PUT) dibiarkan selesai agar tidak setengah jalan.
  const signal = init.signal ?? (scoped && !init.method ? scope.signal : undefined);
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    signal,
    credentials: 'same-origin',
    headers: init.body ? { 'Content-Type': 'application/json', ...init.headers } : init.headers,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ApiError(res.status, text.trim() || res.statusText);
  }

  // Tidak semua endpoint mengembalikan JSON (misalnya /login mengembalikan teks "OK").
  const isJson = (res.headers.get('content-type') ?? '').includes('application/json');
  const text = await res.text();
  return (isJson && text ? JSON.parse(text) : undefined) as T;
};

export const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });

export const put = <T>(path: string, body: unknown) =>
  request<T>(path, { method: 'PUT', body: JSON.stringify(body) });
