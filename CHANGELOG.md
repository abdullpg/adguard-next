# Changelog

Sluice memakai nomor versi sendiri; iBlock (ekstensi browser) juga.

## Sluice 1.1.0 — 2026-12-19

- Halaman **Privacy**: cek kebocoran, "Check a site", proxy Snowflake di dalam binary (mati bawaan).
- **iBlock analytics** dan tab **iBlock** di Query log; riwayat 24 jam, 7 hari, atau 30 hari.
- Dashboard: statistik DNS dan iBlock terpisah, dengan grafik gelombang dan lingkaran.
- Panel digaya ulang (Material 3, font lokal), notifikasi snackbar.
- WARP: pengecualian host dan IP, pilihan protokol, verifikasi ulang saat start.
- DNS sistem dikunci ke Sluice lewat drop-in NetworkManager.
- Perbaikan: query log live, jendela waktu query log, popup setting tidak bisa digulir.
- Keamanan: cek situs menolak alamat lokal dan rentang khusus.
- Query log: tab iBlock memakai tabel yang sama dengan DNS; klik baris untuk melihat aturannya.

## iBlock

Berbasis uBlock Origin 1.77.4 (GPL-3.0).

### 1.3.1
- Popup disusun ulang: situs dan sakelar besar, jumlah blokir (buka untuk peta), Advanced options, dua tombol.
- Setting Sluice menjadi tab **Sluice** di dashboard lengkap.
- Tab baru **Leak test**: IPv4, IPv6, alamat publik WebRTC, dan DNS.
- Halaman Settings dan Filter lists digaya ulang (kartu, sakelar, kolom tengah).
- Daftar AdGuard Annoyances menyala sejak pasang.
- Pesan dari halaman ke ekstensi disusun ulang dari kolom yang dikenal saja.

### 1.3.0
- Nilai situs A sampai F, peta domain halaman, alarm ketikan. Masing-masing punya sakelar.
- Popup dirapikan.

### 1.2.0
- Tolak banner cookie (DuckDuckGo autoconsent 19.4.0, MPL-2.0).
- Pengacak sidik jari, cookie pihak ketiga ditolak, Global Privacy Control, De-AMP.
- Sakelar per situs bawaan uBlock dan popup klasik.
- Keamanan: sinyal mati pengacak sidik jari acak per halaman.

### 1.1.0
- Popup baru (situs, WARP, DNS, Snowflake, "Site broken?") dan detail aturan pemblokir.
