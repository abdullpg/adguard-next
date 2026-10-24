# 09 — UI/UX transformation: audit, capability map, plan

UI: `adguard-next/` (SolidJS 1.9 + Vite 6 + pnpm: `apps/web`, `packages/ui`, `packages/api-client`). Backend: `Adguardhome/` (Go, `/control/*`). `client_v2/` dan `client/` adalah UI upstream dan tidak disentuh.

## Baseline sebelum perubahan
`pnpm typecheck` dan `pnpm build` lolos. **Tidak ada tes** di `adguard-next`. Router hash (`#/<id>`), tanpa breadcrumb, tanpa density, token tanpa success/warning, `StatusPill.warning` tidak pernah divalidasi kontrasnya, dan bottom bar hanya 4 item pertama (10 halaman tak terjangkau di layar sempit).

## Peta kapabilitas (dari endpoint nyata)
| Area | Status | Sumber |
|---|---|---|
| Dashboard, Statistics, Traffic | Ada | `/status`, `/stats`, `/traffic`, `/activity/*` |
| Query log (live SSE, detail, aksi) | Ada | `/querylog`, `/querylog/stream` |
| Insights (anomali, perbandingan) | Ada | halaman Insights |
| Filtering, rewrites, rules, blocked services | Ada | `/filtering/*`, `/rewrite/*`, `/blocked_services/*` |
| Clients, Profiles (+preview dampak) | Ada | `/clients/*`, `/profiles*`, `/config/impact` |
| DNS/upstream, Encryption, DHCP | Ada | `/dns_*`, `/tls/*`, `/dhcp/status` |
| Diagnostics | Ada | `/diagnostics/*`, `/speedtest*` |
| Config: ekspor, snapshot, diff, rollback | Ada | `/config/export`, `/snapshots*` |
| WARP | Ada di Settings (status, connect, pause, **auto-connect**) | `/warp/*` |
| Alerts terpusat | Tidak ada di backend | — |
| Decision trace penuh | Terbatas (`reason` + `rules` per entri) | `/querylog` |
| Policy simulator | Parsial (`/profiles/preview`, `/config/impact`) | — |
| Copilot AI | Tidak ada backend; ditunda | — |
| Impor/restore config | Hanya ekspor + rollback snapshot | — |

## Rencana
1. Design system + shell (selesai, lihat log).
2. Dashboard: rentang waktu bersama, state kosong/error per panel, drill-down ke query log (butuh query log membaca filter dari rute).
3. Pola konfigurasi aman draft/applying/applied/failed untuk DNS, Encryption, DHCP, Filters.
4. Halaman WARP sendiri dan riwayat konfigurasi dengan diff.
5. Tes interaksi komponen (`@solidjs/testing-library` + jsdom).
Ditahan sampai ada data backend: Alerts, decision trace lanjutan, Copilot.
