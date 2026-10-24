# 11 — Master UI/UX spec: gap audit (Phase 1)

Tanggal: 2026-10-23. Objek: `adguard-next/` (SolidJS 1.9 + Vite 6 + pnpm). `client/` dan `client_v2/` adalah UI upstream dan tidak disentuh (lihat [09](09-ui-ux-audit.md)).

## Baseline (sebelum perubahan apa pun)
| Cek | Hasil |
|---|---|
| `pnpm typecheck` | lolos (api-client, ui, web) |
| `pnpm test` | 96/96 lolos (9 berkas) |
| `pnpm build` | lolos; 1 chunk JS 178 kB (gzip 55 kB), CSS 47 kB (gzip 8 kB) |
| lint | tidak ada skrip lint di `adguard-next` |

## Matriks kapabilitas vs spec

Legenda: 1 = ada dan terverifikasi · 2 = ada tapi belum lengkap · 3 = backend ada, UI belum · 4 = backend tidak mendukung · 5 = butuh kerja backend.

| Bagian spec | Status | Bukti / celah |
|---|---|---|
| §4 Token (terang/gelap, success/warning, kontras) | 1 | `tokens.css`, `tokens.test.ts` (54 tes kontras) |
| §5–6 Shell, sidebar 6 grup, drawer/bar sempit | 1 | `destinations.ts` (6 grup sesuai spec), `AppShell`, `Nav*` |
| §7 Header, breadcrumb, command palette (Ctrl+K) | 1 | `breadcrumb()`, `CommandPalette`, `commands.test.ts` |
| §9 Tombol, ikon, switch, tab, chip | 1 | `packages/ui/components` |
| §10 Form: checkbox, radio, number, date | **2** | tidak ada komponen Checkbox/Radio (0 berkas); TextField/Select/TextArea/Switch ada |
| §11–12 Tooltip, popover/menu | 2 | tooltip di 9 berkas, popover/menu di 2; tidak ada primitif bersama dengan deteksi tabrakan viewport |
| §13 Dialog (konfirmasi, form) | 1 | `Dialog`, `ConfirmDialog`, dialog tinjauan di `ConfigApplyBar` |
| §14 Notifikasi: toast, banner bernada | 2 | `Toast`, `Banner`; **tidak ada pusat notifikasi / acknowledgment** (backend alert tidak ada → tipe 4/5) |
| §15 Loading: skeleton, stale, refresh latar | **2** | skeleton 0 berkas; data lama saat refresh belum diberi label stale seragam |
| §16 Code splitting, lazy chart, abort request, virtualisasi | **2** | `lazy/Suspense` 0, `AbortController` 0, satu bundle; query log dibatasi 200/permintaan (tanpa virtualisasi) |
| §17 Motion + reduced motion | 1 | aturan di `base.css`, `Dialog.css`, beberapa halaman |
| §18 Overview | 2 | rentang waktu dashboard tetap (API stats satu rentang, tipe 5) |
| §19 Query log explorer | 2 | filter, SSE live, detail, aksi ada; visibilitas kolom dan kontrol density belum (density ada di `density.ts`) |
| §20 Statistik/grafik | 2 | grafik ada; teks alternatif grafik perlu diperiksa per halaman |
| §21 Traffic & WARP | 2 | WARP di Settings, belum halaman sendiri (rencana 09 butir 4) |
| §22 Filter & blocked services | 1 | pola draft → tinjau → apply, Rule Impact Lab |
| §23 Clients & profil | 2 | ada; tampilan pewarisan kebijakan eksplisit belum |
| §24 DNS/Encryption/DHCP | 2 | DNS, Encryption pakai pola apply; DHCP sengaja hanya-baca (tidak ada endpoint tulis di klien API) |
| §25 Diagnostik/sistem | 1 | Command Center, Config & backup, snapshot/rollback; **impor/restore: tipe 5** |
| §26 Command palette | 1 | rute, aksi; pencarian klien/domain belum |
| §27 Personalisasi | 2 | tema, density; pengaturan timezone/format belum |
| §29 Aksesibilitas | 2 | `focus-visible` 17 berkas, role alert/status 15; belum diaudit end-to-end dengan pembaca layar/keyboard |

## Celah nyata, urut manfaat/risiko
1. **Route-level code splitting + abort request** (§16). Perubahan kecil, terukur, tanpa efek visual. Bundel awal 178 kB → pisahkan halaman berat (Performance, Command Center, Insights, Config).
2. **Skeleton + label stale seragam** (§15). Satu komponen `Skeleton` dan pola `stale` pada `poll.ts`.
3. **Checkbox/Radio** (§10) dipakai di form yang sekarang memakai Switch untuk pilihan non-instan.
4. **Primitif Popover/Tooltip bersama** (§11–12) dengan penempatan sadar-viewport; ganti implementasi per halaman.
5. **Query log**: visibilitas kolom, tabel semantik, paginasi "load more" yang jelas (§19).
6. **Halaman WARP** terpisah (§21).
7. Audit aksesibilitas keyboard + teks alternatif grafik (§29).

## Tidak dikerjakan (spec bertentangan dengan fakta backend)
Pusat notifikasi dengan acknowledgment, skor keamanan, rentang waktu dashboard bebas, impor config: backend tidak menyediakannya. Spec melarang data palsu, jadi ini ditahan sampai ada endpoint.

## Status pengerjaan (2026-10-23)
| Butir | Hasil |
|---|---|
| 1 Code splitting + abort | Selesai. Entry JS 178 → 69 kB; GET dibatalkan saat rute berganti (`resetRequestScope`), POST/PUT tidak |
| 2 Skeleton + stale | Selesai di 8 berkas loading + 4 halaman dengan `StaleNote`; halaman lain belum |
| 3 Checkbox/Radio | `Checkbox`, `RadioGroup` (native input, label, helper). Checkbox dipakai di menu kolom; RadioGroup belum dipakai di form mana pun |
| 4 Tooltip/Popover | `Popover` (atribut `popover` bawaan: top layer, Esc, klik luar, dijepit viewport) dan `initTooltipPlacement` (balik ke bawah dan geser horizontal untuk `data-tooltip`). Popover baru dipakai di query log |
| 5 Query log | Visibilitas kolom (localStorage), `role=table` + `rowgroup`. Density tetap global. Tanpa virtualisasi; batas 200 entri per permintaan tetap |
| 6 Halaman WARP | `warp` di grup Network services; `WarpPanel` dipakai bersama Settings (satu implementasi) + kesehatan tunnel dari `/traffic`. Loss adalah estimasi backend |
| 7 A11y | Ringkasan teks (terbaru/puncak/terendah) di `aria-label` tiga grafik. Uji pembaca layar nyata BELUM dilakukan |
