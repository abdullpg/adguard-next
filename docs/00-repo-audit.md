# 00 — Repository audit, feasibility, and plan

> **Catatan 2026-10-24:** dokumen ini adalah catatan audit saat itu. `client/` dan `client_v2/` sudah dihapus; UI satu-satunya sekarang `adguard-next/`, dibangun lewat `make ui-build`.

Status: **Phase 0 selesai. Belum ada perubahan kode di repo.**
Repo: `Adguardhome/` · branch `master` · tag-describe `v1.0.0-b.1-17-gb13042b0` · commit `b13042b0` · working tree bersih · Go module `github.com/AdguardTeam/AdGuardHome`, `go 1.27.2`.

---

## 1. Repository reconnaissance

### 1.1 Layout yang relevan

| Path | Peran | Catatan |
|---|---|---|
| `main.go` | Entry point produksi | `//go:embed build` — frontend di-embed ke binary |
| `main_next.go` | Entry point build tag `next` | Memakai `internal/next/cmd`, juga meng-embed `build` |
| `internal/home` | Aplikasi legacy: HTTP `/control`, config, clients, install, login | Tempat hampir semua endpoint lama terdaftar |
| `internal/dnsforward` | Engine DNS (proxy, upstream, handler, stats hook) | Hot path. `handleTestUpstreamDNS` ada di `http.go` |
| `internal/filtering` | Engine filtering, rules, `ResultRule`, `FilteringReason` | Sumber field `reason` dan `rules` di query log |
| `internal/querylog` | Query log: memory ring buffer + file, search, JSON | Titik tulis: `querylog.go` (buffer `container.NewRingBuffer`) |
| `internal/stats` | Statistik per-jam/hari | Retention lewat konfigurasi |
| `internal/schedule` | `Weekly`, `DayRange`, `EmptyWeekly()` | Dipakai hanya oleh blocked-services per-klien |
| `internal/client`, `internal/arpdb`, `internal/dhcpd`, `internal/dhcpsvc` | Klien, deteksi, DHCP | — |
| `internal/aghrenameio` | Tulis file atomik | Dasar aman untuk snapshot/rollback |
| `internal/next/*` | Arsitektur baru: `configmgr`, `dnssvc`, `websvc`, `jsonpatch` | **Belum matang**: `websvc` hanya mengekspos `/health-check` yang terdeteksi; changelog-nya `TODO` |
| `client/` | UI React legacy (npm) | `package-lock.json`, dipakai `client` target lama |
| `client_v2/` | UI SolidJS (npm, `AGENTS.md` sendiri) | **UI aktif**: halaman query log dengan `DetailModal` + `ActionFooter` |
| `openapi/openapi.yaml` | Spesifikasi API (OpenAPI 3.2.0, 81 path) | Sumber kebenaran API. Klien `client_v2` dibangkitkan `orval` |
| `Makefile` | `build`, `quick-build`, `js-build`, `go-build`, `lint`, `test` | `golangci-lint` dan `staticcheck` **tidak terpasang** di mesin ini |

### 1.2 Dua UI dan satu rewrite

- **Dua UI**: `client/` (React legacy) dan `client_v2/` (SolidJS). Yang dipakai di `main.go` adalah build yang dihasilkan `make js-build` ke `build/`.
- **Rewrite `internal/next`** berjalan di belakang build tag `next`. Belum punya API lengkap, jadi **tidak dijadikan target** untuk fitur baru. Fitur dibangun di `internal/home` + `dnsforward` + `querylog` supaya kompatibel dengan `client_v2` dan dengan perilaku produksi.

### 1.3 Endpoint yang sudah ada (ringkas)

`/control/status`, `/control/stats`, `/control/stats/config`, `/control/querylog` (`older_than`, `offset`, `limit`, `search`, `response_status`, `reason`), `/control/querylog/config`, `/control/querylog_clear`, `/control/filtering/*` (termasuk `set_rules`, `check_host`), `/control/clients/*` (termasuk `search`, `find`), `/control/dns_info`, `/control/dns_config`, `/control/test_upstream_dns`, `/control/access/*`, `/control/rewrite/*`, `/control/blocked_services/*`, `/control/dhcp/*`, `/control/tls/*`, `/control/install/*`, `/control/login`, `/control/logout` (**GET**), `/control/profile`.

Tidak ada: streaming (tidak ada `http.Flusher` atau `text/event-stream` di `internal/`), endpoint ekspor config, snapshot/rollback API, endpoint diagnostik IPv4/IPv6/DNSSEC, atau fitur AI.

### 1.4 Tooling dan verifikasi

- Go: `go.mod` meminta `go1.27.2`. Toolchain `go1.27.2` ada di module cache, dan `GOTOOLCHAIN=go1.27.2 go build .` **berhasil** (sudah diuji, binary 38 MB).
- Tes Go belum dijalankan penuh di audit ini. Perlu dijalankan sebelum merge.
- Lint: `golangci-lint` dan `staticcheck` belum tersedia. Perlu dipasang atau dijalankan lewat `make go-lint` di mesin yang punya alatnya.

---

## 2. Feasibility matrix

Legenda: **Ada** = sudah berfungsi · **Parsial** = ada fondasi, perlu tambahan · **Baru** = kode baru.

| # | Fitur | Status | Yang sudah ada | Lokasi implementasi | Gap |
|---|---|---|---|---|---|
| 1a | Query log explorer (filter, investigasi) | **Parsial** | Search `search`, `response_status`, `reason`, `older_than`, paging; UI `client_v2/src/components/QueryLog` | `internal/querylog/http.go`, `searchparams.go` | Filter tersimpan, ekspor CSV/JSON, pencarian rentang waktu di UI |
| 1b | Live query log (tanpa polling) | **Baru** | Titik tulis tunggal di `querylog.go` (ring buffer) | `internal/querylog/querylog.go` + endpoint baru di `http.go` | SSE endpoint, fan-out non-blokir |
| 1c | "Kenapa diblokir?" + aturan cocok | **Ada** (client_v2) | `entry.reason`, `entry.rules` (`text`, `filter_list_id`), `DetailModal` + `ActionFooter` | `client_v2/.../DetailModal`, `querylog/json.go` | Belum ada di UI baru `adguard-next` → **port**, bukan tulis ulang |
| 1d | Satu klik buat pengecualian | **Ada** (client_v2) | `onBlock`, `onAddToAllowlist`, `onAllowService`, `onDisableFilter`, `onRemoveRewrite` | `ActionFooter.tsx`, `/control/filtering/set_rules`, `/control/access/set` | Hanya di UI lama. Pesan penjelasan belum sekuat yang diminta |
| 2 | Per-klien scheduled filtering | **Parsial** | Klien punya `FilteringEnabled`; `schedule.Weekly`, `DayRange`, `EmptyWeekly()` sudah dipakai untuk blocked-services per klien | `internal/home/clients.go`, `internal/schedule`, `internal/filtering/blocked.go` | Jadwal untuk `filtering_enabled` belum ada; perlu evaluasi jadwal di jalur filtering |
| 2b | Pause sementara per klien/global | **Parsial** | Pause global ada: `/control/protection` dengan `duration` (ms) | `internal/home` (protection) | Pause per klien belum ada |
| 3 | Diagnostik upstream berulang | **Parsial** | `/control/test_upstream_dns` mengembalikan satu hasil per server | `internal/dnsforward/http.go` (`handleTestUpstreamDNS`) | Pengukuran berulang, histogram, klasifikasi kegagalan (timeout/refused/NXDOMAIN/TLS), riwayat |
| 4 | Profil kebijakan + analisis dampak | **Baru** | Blocked services dan filter list sudah ada sebagai bahan profil | `internal/home` | Model profil, dan analisis dampak (berapa domain/klien terdampak) |
| 5 | Snapshot config, apply aman, rollback | **Parsial** | `aghrenameio` (tulis atomik); `configmigrate`; `--check-config` | `internal/aghrenameio`, `internal/configmigrate`, `internal/home/config.go` | Snapshot per-perubahan, validasi sebelum apply, rollback otomatis |
| 6 | Perbandingan historis (config dan event DNS) | **Parsial** | Statistik per jam/hari, query log dengan `older_than` | `internal/stats`, `internal/querylog` | Diff config antar snapshot, perbandingan periode |
| 7 | Diagnostik IPv4/IPv6/DNSSEC/timeout/konektivitas | **Parsial** | Flag `dnssec_enabled`, `disable_ipv6`, `upstream_timeout`, `test_upstream_dns` | `internal/dnsforward` | Endpoint diagnostik terpadu dengan hasil terklasifikasi |
| 8 | Troubleshooting dan rekomendasi AI | **Baru** | — | Modul baru `internal/ai` (lihat §4) | Semuanya |
| X1 | Config sebagai kode (ekspor YAML, git) | **Parsial** | File YAML sudah ada di disk | `internal/home/config.go`, `internal/configmigrate` | Endpoint ekspor, normalisasi, dan integrasi git |
| X2 | Deteksi anomali (tracker baru, DGA) | **Baru** | Data query log dan stats | `internal/querylog`, modul baru | Heuristik, dan jalur "blokir satu klik" memakai fitur 1d |
| X3 | Binary tunggal dengan UI baru | **Parsial** | `go:embed build` sudah ada | `main.go`, `Makefile` (`js-build`) | UI yang di-embed masih `client_v2`. UI `adguard-next` belum punya build untuk `build/` |

---

## 3. Arsitektur yang diusulkan

Prinsip: **DNS engine tidak diubah** kecuali untuk satu titik fan-out non-blokir di query log. Fitur baru hidup sebagai paket terpisah yang membaca data yang sudah ada.

```
            ┌─────────────── DNS hot path (tidak berubah) ───────────────┐
client ──► dnsforward ──► filtering ──► upstream        querylog.Add(entry)
                                                           │   (ring buffer)
                                                           ▼
                                                  fan-out non-blokir (baru)
                                                           │
            ┌──────────────────────────────────────────────┴──────────┐
            ▼                                                          ▼
   /control/querylog/stream (SSE, baru)                      internal/ai (opsional)
                                                                       │
 /control/diagnostics/* (baru) ◄── internal/dnsforward (probe)        │
 /control/snapshots/*   (baru) ◄── internal/home (aghrenameio)  ◄─────┘ tool read-only
 /control/export/config (baru) ◄── internal/home (YAML)                 + approval untuk tulis
```

Aturan:
- Endpoint baru diregistrasi lewat `HTTPReg.Register` yang sudah ada, dan spesifikasinya ditulis di `openapi/openapi.yaml`. Klien `client_v2` dibangkitkan ulang lewat `make api:generate`, **tidak diedit manual**.
- Setiap perubahan config lewat jalur yang sama dengan endpoint lama (validator yang sudah ada di `configvalidator.go` dan `checkUpstream*`).
- Fitur AI berada di belakang interface `Provider`. Jika provider tidak tersedia, fitur AI mati dan DNS tetap jalan.

### 3.1 Interface AI (rancangan, belum diimplementasikan)

```go
// internal/ai — rancangan
type Provider interface {
    Complete(ctx context.Context, req Request) (Response, error) // tanpa tool-call bebas
}

type Tool struct {
    Name     string
    Scope    Scope      // ScopeRead | ScopeWrite (write selalu butuh approval)
    Schema   json.RawMessage
    Run      func(ctx context.Context, args json.RawMessage) (any, error)
}
```

Tool hanya memanggil fungsi Go yang typed (mis. `querylog.Search`, `dnsforward.ProbeUpstream`). Tidak ada eksekusi shell. Semua data dari query log, nama domain, dan respons remote diperlakukan sebagai untrusted: dibungkus sebagai data, dibatasi panjangnya, dan tidak pernah dijadikan instruksi.

---

## 4. Risiko

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Perubahan di `querylog.Add` memperlambat DNS | Latensi naik di hot path | Fan-out non-blokir (`select default`), buffer subscriber terbatas, subscriber lambat di-drop. Ukur sebelum dan sesudah |
| Konflik merge dengan upstream | Sulit sinkron | Batasi perubahan di `internal/home`, `querylog`, `dnsforward` ke titik tambahan. Hindari mengubah fungsi yang sudah ada |
| `openapi.yaml` dan klien yang dibangkitkan tidak sinkron | Build UI gagal atau API tidak terdokumentasi | Selalu regenerate lewat `make api:generate`. Jangan edit file hasil generate |
| Dua UI (`client/` dan `client_v2/`) | Fitur harus ditambah di dua tempat | Target hanya `client_v2`, dan `client/` dibiarkan |
| `internal/next` berubah cepat | Pekerjaan bisa usang | Tidak disentuh untuk milestone ini |
| Jadwal filtering mengubah perilaku DNS | Klien tiba-tiba tidak terfilter | Jadwal default kosong. Perubahan hanya aktif jika dikonfigurasi. Uji dengan waktu simulasi |
| Fitur AI membocorkan data atau mengubah config diam-diam | Keamanan dan kepercayaan | Tool read-only dulu. Tulis selalu butuh approval eksplisit dan dicatat. Tidak ada shell |
| `golangci-lint`/`staticcheck` tidak terpasang | Lint tidak bisa dijalankan | Pasang alatnya sebelum merge, atau tandai sebagai belum diverifikasi |
| Snapshot config menyimpan rahasia | Kebocoran kredensial | Snapshot memakai izin `0600`, dan `password` di-hash seperti biasa. Verifikasi di tes |

---

## 5. Rencana prioritas

1. **M1 — Live query log (SSE).** Fitur baru yang paling kecil dan bisa diuji sendiri. Menyentuh satu titik di `querylog`, tanpa mengubah engine DNS. (Lihat §6.)
2. **M2 — Port "kenapa diblokir" ke UI baru.** Sudah ada di `client_v2`, tinggal dipindah ke `adguard-next`. Tidak ada perubahan Go.
3. **M3 — Diagnostik upstream berulang** (klasifikasi kegagalan + riwayat). Memperluas `handleTestUpstreamDNS`.
4. **M4 — Jadwal filtering per klien** memakai `schedule` yang sudah ada.
5. **M5 — Ekspor config dan snapshot** (aman, dengan rollback).
6. **M6 — Deteksi anomali dan tindakan satu klik.**
7. **M7 — Modul AI** (read-only dulu, lalu write dengan approval).
8. **M8 — Embed UI baru** lewat `go:embed build`.

Urutan ini mengikuti nilai terhadap risiko: M1 hampir tanpa risiko, M2 dan M3 memakai kode yang sudah ada, dan AI paling akhir karena paling bergantung pada yang lain.

---

## 6. Milestone pertama (M1): live query log lewat SSE

**Tujuan:** UI bisa menerima entri query log baru tanpa polling.

**Lokasi:**
- `internal/querylog/querylog.go` — tambah fan-out subscriber setelah entri masuk buffer.
- `internal/querylog/http.go` — endpoint `GET /control/querylog/stream` (`text/event-stream`).
- `openapi/openapi.yaml` — dokumentasi endpoint.

**Kriteria penerimaan:**
1. Setiap entri baru terkirim ke semua subscriber aktif dengan format JSON yang sama dengan `/control/querylog`.
2. Subscriber yang lambat **tidak** memblokir `Add`. Entri yang tidak terkirim dihitung dan dicatat, bukan menunggu.
3. Koneksi ditutup saat klien putus atau context dibatalkan. Tidak ada goroutine yang bocor.
4. Endpoint memerlukan autentikasi seperti endpoint `/control` lain.
5. Nonaktif jika query log dimatikan (konsisten dengan `querylog/config`).
6. Tidak ada perubahan perilaku untuk endpoint lama dan config yang ada.

**Tes:**
- Unit: subscriber menerima entri; subscriber lambat di-drop tanpa blok; pembatalan context menutup subscriber (`go test -race`).
- Benchmark: `Add` sebelum dan sesudah, dengan dan tanpa subscriber. Target: tidak ada regresi signifikan.
- Integrasi: HTTP `GET /control/querylog/stream` dengan auth, menerima event setelah query DNS dikirim.
- Kompatibilitas: `openapi` lolos validasi, dan `/control/querylog` tidak berubah.

**Verifikasi yang belum dilakukan di audit ini:** tes Go belum dijalankan, dan benchmark belum diukur. Keduanya termasuk pekerjaan M1.

---

## 7. Yang tidak dilakukan di audit ini

- Tidak ada perubahan kode di repo.
- Tidak ada perubahan di `internal/next`.
- Tidak ada pekerjaan AI.
- `golangci-lint`, `staticcheck`, dan tes Go penuh belum dijalankan.
