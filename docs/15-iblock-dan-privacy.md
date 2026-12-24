# iBlock dan halaman Privacy

## iBlock

Ekstensi uBlock Origin 1.78.2 yang diberi nama dan tampilan Sluice, ditambah integrasi dengan server.
Tertanam di binary (`Adguardhome/internal/home/iblock.zip`).

### Memasang di Brave
1. Panel Sluice, menu **iBlock analytics**, klik **Download**.
2. **Ekstrak** zip ke folder yang tetap. Folder berisi `manifest.json` itulah yang dipilih.
3. `brave://extensions`, nyalakan Developer mode, **Load unpacked**.
4. Matikan pemblokir lain (uBlock lama, AdGuard, uMatrix).
5. Login ke panel Sluice di Brave supaya sakelar di popup aktif.

Folder berisi `sluice.json` dengan token laporan. Jangan dibagikan.

### Memindahkan setting dari uBlock lama
Di uBlock lama: **Settings**, **Back up to file**. Di iBlock: **Settings**, **Restore from file**.
Ini membawa daftar filter, aturan sendiri, dan situs tepercaya persis seperti aslinya.
Restore menimpa bawaan iBlock, jadi cek lagi "Prevent WebRTC from leaking local IP addresses".

### Tampilan dan uji kebocoran
Popup: sakelar atas untuk situs ini, kotak jumlah membuka peta dan daftar yang diblokir,
**Advanced options** berisi sisanya (posisinya diingat). Dashboard punya tab **Sluice** dan **Leak test**.

Leak test berjalan di halaman ekstensi: alamat lewat `cdn-cgi/trace` Cloudflare, alamat publik WebRTC,
dan apakah domain iklan diblokir DNS. Kebocoran DNS penuh dan sidik jari butuh situs luar (ditautkan).

### Menguji pemblokiran
Brave Shields memblokir lebih dulu daripada ekstensi. Di profil uji baru Shields menyala, sehingga
iBlock tampak tidak memblokir. Uji dengan aturan yang hanya ada di iBlock, atau matikan Shields.

### Daftar filter bawaan
uBlock filters (Ads, Badware, Privacy, Unbreak, Quick fixes), EasyList, EasyPrivacy, URLhaus,
Peter Lowe, AdGuard URL Tracking, uBlock Annoyances, AdGuard Annoyances (4), ABPindo.
Daftar cookie sengaja mati: banner yang disembunyikan tidak bisa ditolak otomatis.
Registri `assets.json` dikunci ke salinan lokal; isi daftar tetap diperbarui otomatis.

### Fitur
| Fitur | Catatan |
|---|---|
| Situs rusak? | Menampilkan yang diblokir di halaman itu beserta aturannya |
| Izinkan 10 menit | Aktif lagi sendiri |
| Nilai A sampai F, peta halaman | Dari domain pihak ketiga, percobaan sidik jari, pembacaan ketikan |
| Alarm ketikan | Alarm, bukan pengaman: `FormData` dan skrip inline tidak terlihat |
| Tolak cookie | Aturan yang butuh menjalankan kode di halaman tidak didukung |
| Sidik jari | Canvas, WebGL, audio, CPU, RAM, bahasa. Tidak menjangkau Worker dan font |
| Sinkron ke panel | Domain, jenis, situs, aturan. Alamat lengkap tidak dikirim; incognito tidak dicatat |

### Membangun ulang
```sh
ublock-theme/build.sh                 # mengunduh rilis uBlock dan autoconsent (dicek SHA-256)
node ublock-theme/sluice-grade.test.mjs
cd Adguardhome && make ui-build && go build -o AdGuardHome .
```
Ekstensi tidak memperbarui diri. Setelah dibangun ulang: unduh lagi, ekstrak, tekan reload.

### Jebakan yang sudah ditemui
- `version_name` di manifest dibaca uBlock sebagai versi; semua daftar filter lepas.
- MV2 mengabaikan `"world": "MAIN"`; skrip halaman disisipkan lewat elemen `<script>`.
- Server menolak `Content-Type` pada permintaan tanpa isi.

## Halaman Privacy
- **Is everything going through Sluice?**: WARP, DNS sistem dan adapter internet, kunci DNS adapter baru,
  secure DNS tiap browser (hanya Windows: dibaca dari `Local State`), laporan iBlock terakhir, alamat yang dikecualikan.
- **Check a site**: membedakan blokir Sluice, blokir operator, dan penolakan dari situs.
- **Snowflake**: relay untuk pengguna Tor yang disensor, tidak pernah menjadi exit. Mati bawaan.

## Kunci DNS sistem
`/etc/NetworkManager/conf.d/90-sluice-dns.conf`. Membatalkan: hapus berkas itu, lalu
`systemctl reload NetworkManager`.

Di Windows kuncinya adalah aturan NRPT `.` ke `127.0.0.1` dan `::1`
(lihat: `Get-DnsClientNrptRule`).

## Halaman Traffic dan kuota
Angkanya berasal dari penghitung adapter, jadi trafik lokal (misalnya AudioRelay lewat tethering USB)
ikut terhitung walau tidak memotong kuota. Sluice hanya menangani DNS: batas kecepatan per perangkat
harus diatur di router atau hotspot.

## API tambahan
Semua butuh login kecuali `POST /control/iblock/report` (token, hanya dari mesin ini).

`/control/iblock/{extension.zip,report,stats,log,clear,config,config/set}`,
`/control/snowflake/{status,config}`, `/control/privacy/system`, `/control/sitecheck`,
`/control/warp/split/ips[/add|/remove]`, `/control/warp/tunnel[/set]`.
