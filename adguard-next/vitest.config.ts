import { defineConfig } from 'vitest/config';

// Solid harus memakai build klien (bukan SSR) agar createResource/createRoot bisa diuji di Node.
export default defineConfig({ resolve: { conditions: ['browser', 'development'] } });
