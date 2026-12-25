# Halaman Traffic

Tab: **Overview** (grafik WARP/kartu jaringan), **Apps**, **Domains**, **Browser** (iBlock), **Devices**, **Speed test**.

## Data per aplikasi

- Kode: `Adguardhome/internal/appnet`. API: `GET /control/traffic/apps`.
- Sumber: ETW `Microsoft-Windows-Kernel-Network` (byte per PID, TCP dan UDP) dan `GetExtendedTcpTable` (koneksi terbuka). Butuh hak admin.
- Hanya Windows 64-bit dan hanya komputer tempat Sluice berjalan. Linux (eBPF) belum dibuat.
- Nama domain berasal dari jawaban DNS yang lewat Sluice. IP bersama (CDN) dihitung ke nama terakhir.
- Total harian disimpan 7 hari di `app-traffic.json`. Byte per domain hanya hari ini.
- Dengan WARP aktif, data muncul di aplikasi dan di layanan WARP.
- Uji langsung (admin): `SLUICE_LIVE=1 go test ./internal/appnet -run live -v`.
- Sesi trace bernama `SluiceAppNet`. Sesi real-time tanpa pembaca (sisa proses yang dimatikan paksa) membekukan hitungan semua sesi lain; start berikutnya mengambil alih sesi sendiri. Cek: `logman query -ets`; hentikan: `logman stop <nama> -ets`. Instance kedua di komputer yang sama akan mengambil alih sesi dari instance pertama.

## Fitur lain yang ditambahkan (2026-12-25)

- Query log: pencarian dan status disaring di server, muat data lama, ekspor CSV, blokir/izinkan dari baris, izinkan sementara (10 menit, 1 jam, 1 hari).
- Izinkan sementara: `POST /control/filtering/temp_allow`; disimpan di `temp-allow.json`, aturan dihapus sendiri, juga setelah restart. Aturan buatan sendiri tidak disentuh.
- Uji daftar filter: `POST /control/filtering/list_impact` (maks 16 MB, query 7 hari).
- Privacy: `GET /control/privacy/report`. Skor aplikasi = persen domain yang tidak diblokir daftar filter. Sumber per aplikasi: ETW `Microsoft-Windows-DNS-Client`; browser dengan DNS sendiri tidak terlihat.
- Encryption: `POST /control/tls/generate` menulis ke `certs/<waktu>/` di work dir; kunci CA dibuang dan CA dibatasi ke nama server dan IP komputer ini. Unduh: `GET /control/tls/ca`. QR memakai profil Apple DoH.
- iBlock (panel): tab Overview/Browsers/Setup, ekspor log, filter situs, blokir di DNS. Ekstensi tidak diubah.

## Ide berikutnya (belum dikerjakan)

- Traffic: kuota harian per aplikasi, batas upload (QoS Windows), blokir internet per aplikasi (Windows Firewall), peringatan aplikasi baru.
- DNS: pilih upstream tercepat otomatis, DNS per domain atau perangkat.
- Mode router (firewall, limit per perangkat): hanya masuk akal di Linux sebagai gateway, dengan nftables dan `tc`.
