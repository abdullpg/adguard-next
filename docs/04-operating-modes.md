# 04 — Operating modes

Mode mengatur fitur opsional. Tujuannya: setiap fitur baru bisa dimatikan tanpa mengubah kode, dan layanan DNS inti tetap sama di semua mode.

## Konfigurasi

Di `AdGuardHome.yaml`:

```yaml
features:
  mode: standard   # safe | standard | lab
```

- Jika blok `features` tidak ada, atau `mode` kosong, nilainya **`standard`**. Instalasi yang sudah ada tidak berubah.
- Nilai selain tiga di atas **menolak startup** dengan pesan error yang menyebut nilai yang salah.
- Mode dibaca saat start. Ubah mode, lalu restart layanan.

## Mode

| Mode | Fungsi | Fitur opsional |
|---|---|---|
| `safe` | Hanya layanan inti. Dipakai jika fitur baru bermasalah | Semua mati |
| `standard` | Default. Fitur yang sudah diuji aktif | `querylog_live_stream` aktif |
| `lab` | Untuk fitur eksperimental yang belum aktif di `standard` | Sama dengan `standard` saat ini |

Layanan DNS (filtering, upstream, cache, statistik, query log dasar) **tidak** bergantung pada mode. Mode hanya mengatur fitur tambahan.

## Fitur yang diatur

| Fitur | Nama internal | `safe` | `standard` | `lab` |
|---|---|---|---|---|
| Live query log (SSE) | `querylog_live_stream` | mati, route tidak terdaftar | aktif | aktif |
| Diagnostik upstream berulang | `upstream_diagnostics` | mati, endpoint tidak terdaftar | aktif | aktif |
| Jadwal filtering per klien | `client_filtering_schedule` | disimpan tapi tidak diterapkan | aktif | aktif |
| Ekspor config dan snapshot rollback | `config_snapshots` | endpoint mati. Snapshot tetap dibuat | aktif | aktif |
| Analisis dampak config (dry run) | `config_impact` | endpoint mati | aktif | aktif |
| Perbandingan statistik dan anomali | `stats_compare` | endpoint mati | aktif | aktif |
| Profil kebijakan | `policy_profiles` | endpoint mati | aktif | aktif |

## Menambah fitur baru

1. Tambahkan konstanta `Feature` di `internal/featuremode/featuremode.go`.
2. Isi `Enabled` sesuai mode. Default untuk fitur yang belum diuji adalah **mati** di `standard`.
3. Pasang gate di titik registrasi (contoh: `LiveStream` di `querylog`), bukan di jalur DNS.
4. Tambahkan baris di tabel di atas, dan tes di `featuremode_test.go`.

## Batasan

- Mode belum bisa diubah lewat API atau UI. Itu fitur terpisah.
- Mode belum mengatur fitur M2–M14 karena belum ada.
