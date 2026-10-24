# 01 — Roadmap

> **Catatan 2026-10-24:** `client/` dan `client_v2/` sudah dihapus. Pertanyaan target UI di bawah terjawab: `adguard-next` adalah UI satu-satunya.

Dasar: [00-repo-audit.md](00-repo-audit.md). Urutan mengikuti nilai terhadap risiko. Setiap milestone berdiri sendiri, punya kriteria penerimaan, dan bisa dibatalkan tanpa merusak milestone sebelumnya.

Aturan umum untuk semua milestone:
- DNS engine tidak diubah, kecuali titik tambahan yang sudah dijelaskan di audit.
- Tes unit, `go test -race`, dan benchmark untuk jalur yang disentuh.
- Spesifikasi API di `openapi/openapi.yaml` diperbarui, lalu klien di-generate ulang. Tidak diedit manual.
- Config lama tetap terbaca (uji kompatibilitas mundur).
- Setelah setiap milestone: tes DNS dasar tetap lolos dan layanan DNS tetap merespons.

## Fase

### Fase 0 — Audit dan rencana (selesai)
- Audit repo, matriks kelayakan, arsitektur, risiko, roadmap.
- Keluaran: `docs/00-repo-audit.md`, `docs/01-roadmap.md`.

### Fase 1 — Fondasi dan nilai cepat
| Milestone | Isi | Lokasi utama | Kriteria selesai |
|---|---|---|---|
| **M1** (selesai, belum di-commit) | Live query log lewat SSE | `internal/querylog/querylog.go`, `http.go`, `openapi.yaml` | Entri baru sampai ke subscriber tanpa polling; subscriber lambat tidak memblokir `Add`; koneksi tertutup dengan bersih; benchmark `Add` tidak regresi signifikan |
| **M2** (selesai, lihat log) | Port "kenapa diblokir" dan aksi satu klik ke UI baru `adguard-next` | `apps/web` (repo sluice), referensi `client_v2/.../DetailModal` | Dari baris log bisa melihat aturan yang cocok, lalu blokir atau izinkan dengan satu klik; tidak ada perubahan Go |
| **M3** (selesai, lihat log) | Diagnostik upstream berulang | `internal/dnsforward/http.go` (`handleTestUpstreamDNS`) | Pengukuran N kali, hasil dengan median dan p95, kegagalan terklasifikasi (timeout, refused, NXDOMAIN, TLS, dll), dan riwayat tersimpan |

### Fase 2 — Kontrol dan keamanan config
| Milestone | Isi | Lokasi utama | Kriteria selesai |
|---|---|---|---|
| **M4** (selesai, lihat log) | Jadwal filtering per klien | `internal/home/clients.go`, `internal/schedule`, jalur filtering | Klien bisa punya jadwal aktif/nonaktif per hari dan jam; default kosong; uji dengan waktu simulasi |
| **M5** (selesai, lihat log) | Ekspor config (YAML) dan snapshot dengan rollback | `internal/home/config.go`, `internal/aghrenameio`, `internal/configmigrate` | Ekspor menghasilkan YAML yang bisa dibaca ulang; snapshot dibuat sebelum setiap perubahan; rollback memulihkan keadaan sebelumnya; izin file `0600`; password tidak bocor |
| **M6** (selesai, lihat log) | Analisis dampak sebelum apply | `internal/home`, `internal/configvalidator` | Sebelum menerapkan perubahan, tampil ringkasan dampak (klien, domain, filter yang berubah) dan validasi lolos |

### Fase 3 — Analitik dan deteksi
| Milestone | Isi | Lokasi utama | Kriteria selesai |
|---|---|---|---|
| **M7** (selesai, lihat log) | Perbandingan historis: config antar snapshot dan periode statistik | `internal/stats`, `internal/querylog`, snapshot dari M5 | Diff config tampil; perbandingan dua periode untuk query dan blokir |
| **M8** (selesai, lihat log) | Deteksi anomali (tracker baru, domain mirip DGA) | Modul baru di `internal/querylog` atau `internal/anomaly` | Heuristik punya tes dengan contoh positif dan negatif; hasil memakai jalur blokir satu klik dari M2; tidak ada blokir otomatis tanpa persetujuan |

### Fase 4 — Diagnostik lanjutan
| Milestone | Isi | Lokasi utama | Kriteria selesai |
|---|---|---|---|
| **M9** (selesai, lihat log) | Diagnostik IPv4, IPv6, DNSSEC, timeout, dan konektivitas resolver | `internal/dnsforward` (probe), endpoint `/control/diagnostics/*` | Satu endpoint menghasilkan status per aspek dengan kode kegagalan yang jelas |
| **M10** (selesai, lihat log) | Profil kebijakan | `internal/home` | Profil bisa diterapkan ke klien; perubahan profil lewat jalur validasi dan snapshot M5 |

### Fase 5 — Asisten AI (opsional, paling akhir)
| Milestone | Isi | Kriteria selesai |
|---|---|---|
| **M11** | Interface `Provider` dan registry tool read-only | Hanya tool baca yang tersedia. Tidak ada eksekusi shell. Provider mati tidak memengaruhi DNS |
| **M12** | Rekomendasi troubleshooting (read-only) | Jawaban mengutip data diagnostik dan query log, dan data dari luar diperlakukan sebagai untrusted |
| **M13** | Perubahan config lewat AI, dengan persetujuan | Setiap perubahan divalidasi, memerlukan persetujuan eksplisit, dan dicatat beserta rollback |

### Fase 6 — Distribusi
| Milestone | Isi | Kriteria selesai |
|---|---|---|
| **M14** (selesai, lihat log) | Embed UI baru lewat `go:embed build` | Satu binary menyajikan UI baru; `make build` menghasilkan binary tanpa Docker |

## Ketergantungan

```
M1 ──► M2 (opsional, memakai SSE untuk pembaruan live)
M3 ──► M9 (diagnostik lanjutan memakai probe yang sama)
M5 ──► M6, M7, M10
M5 + M8 ──► M13
M2 ──► M8 (aksi blokir), M13
M11 ──► M12 ──► M13
Semua ──► M14
```

## Hal yang sengaja tidak dijadwalkan

- Rewrite `internal/next`. Dipantau, tidak disentuh.
- UI `client/` (React legacy). Dibiarkan.
- Layanan cloud atau sinkronisasi multi-node.

## Keputusan yang perlu dikonfirmasi

1. Target UI untuk M2 dan M14: `client_v2` tetap, atau `adguard-next` yang menggantikannya.
2. Provider AI pertama: lokal (misalnya Ollama) atau cloud. Interface `Provider` dibuat netral, jadi keduanya bisa.
3. Apakah M1 boleh langsung dikerjakan di repo `Adguardhome` pada branch baru.
