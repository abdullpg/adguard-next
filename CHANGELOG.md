# Changelog

Sluice memakai nomor versi sendiri; iBlock (ekstensi browser) juga.

## Sluice 1.3.0 — belum dirilis

- **Traffic** dirancang ulang: Overview, Apps, Domains, Browser, Devices, Speed test. Di Windows ada pemakaian data per aplikasi, koneksi aktif, dan domain (lewat ETW); di Linux belum.
- **Query log**: pencarian dan status disaring di server, muat data lama, ringkasan, ekspor CSV, Allow/Block dari baris, tampilan ringkas di ponsel.
- **Izinkan sementara** domain yang diblokir (10 menit, 1 jam, 1 hari).
- **Filters**: uji dampak sebuah daftar filter terhadap query 7 hari sebelum ditambahkan.
- **Privacy**: skor per aplikasi berdasarkan pelacak yang dihubungi, dan laporan mingguan.
- **Encryption**: wizard sertifikat DoH/DoT, peringatan kedaluwarsa, QR untuk iPhone/iPad.
- **iBlock analytics**: tab Overview/Browsers/Setup, blokir di DNS, filter situs, ekspor log. Ekstensi tetap 1.4.0.
- API baru: `traffic/apps`, `filtering/temp_allow`, `filtering/list_impact`, `privacy/report`, `tls/generate`, `tls/ca`.

## Sluice 1.2.0 — 2026-12-24

- Server digabung dengan AdGuard Home **v1.0.3** (termasuk perbaikan keamanan GHSA-8xv2-p3c9-j63f dan GHSA-m4q5-2f42-6fcx). Skema config naik dari 34 ke 35; nilai pengaturan tidak berubah.
- Privacy: kartu **Is everything going through Sluice?** menambah adapter internet, secure DNS tiap browser (Brave, Chrome, Edge di Windows), dan laporan iBlock terakhir.
- Privacy: Windows dengan aturan NRPT ke Sluice tidak lagi dilaporkan bocor hanya karena adapter punya DNS sendiri.
- Panel dirancang ulang: menu dikelompokkan dengan tab, dua kolom di layar lebar, garis bantu pada grafik.
- Perbaikan: mode MASQUE di halaman WARP selalu tampil sebagai pilihan pertama setelah refresh, padahal sudah tersimpan.
- Perbaikan: Blocked services memakai `/blocked_services/get` dan `/update` karena API lama dihapus upstream; jadwal blokir dipertahankan.
- API lama yang dihapus upstream juga hilang di sini (`querylog_info`, `querylog_config`, `stats_info`, `stats_config`, `safesearch/enable|disable`, `clients/find`, `blocked_services/list|set|services`, `i18n/*`). Klien pihak ketiga yang lama perlu diperbarui.
- `release.sh` juga membangun Windows (amd64 dan arm64).
- Akurasi trafik dan iBlock: celah sampling tidak lagi dihitung, blokir dicatat pada jam kejadiannya, entri broadcast dan multicast tidak dianggap perangkat.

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

Berbasis uBlock Origin 1.78.2 (GPL-3.0).

### 1.4.0
- Dasar naik ke uBlock Origin 1.78.2 (termasuk perbaikan keamanannya). Butuh Chromium 119 atau lebih baru.
- Perbaikan untuk 1.78: mesin filter pindah ke `µBlock.staticNetFilteringEngine`; `build.sh` sekarang gagal bila skrip Sluice mengimpor ekspor yang tidak ada.
- Laporan yang gagal terkirim ke Sluice disimpan dan dikirim ulang.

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
