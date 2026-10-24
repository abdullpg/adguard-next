import { createSignal } from 'solid-js';

/** Status koneksi browser. Ping ke /control/status bisa ditambahkan nanti. */
const [online, setOnline] = createSignal(navigator.onLine);

window.addEventListener('online', () => setOnline(true));
window.addEventListener('offline', () => setOnline(false));

export const connection = { online };
