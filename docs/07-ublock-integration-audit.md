# 07 — Audit integrasi uBlock Origin dengan Sluice

Status: **audit selesai, belum ada kode integrasi.** Tidak ada perubahan di `uBlock/` maupun `Adguardhome/`.
Tanggal: 2026-10-23.

- Ekstensi: `sluice/uBlock/` (fork `abdullpg/uBlock` dari `gorhill/uBlock`), branch `master`, versi `1.15.11.0`, lisensi GPL-3.0.
- DNS: `sluice/Adguardhome/` (fork AdGuard Home), branch `master`, lisensi GPL-3.0.
- Pertanyaan: bisakah uBlock Origin terhubung ke Sluice dan ke sistem AdGuard, dan apa risikonya?

---

## 1. Ringkasan

- **Bisa dihubungkan, tapi tidak dengan cookie.** Sesi Sluice memakai cookie `agh_session` dengan `SameSite=Lax` dan `HttpOnly`. Ekstensi tidak akan mengirim cookie itu ke `127.0.0.1:3000`. Jalur yang realistis adalah **Basic auth** yang dikirim eksplisit oleh ekstensi.
- **Ada satu jalur yang paling kecil dan paling aman untuk tahap pertama.** Ekstensi menambahkan aturan `||domain^` ke aturan kustom Sluice ketika pengguna menekan "blokir" atau "izinkan" di popup. Ini cukup untuk memberi nilai nyata.
- **Ada satu jebakan API yang harus ditangani.** `POST /control/filtering/set_rules` **menimpa seluruh aturan kustom**, bukan menambah. Ekstensi harus membaca dulu, lalu menulis gabungannya.
- **Risiko terbesar bukan teknis.** Kredensial admin Sluice akan tersimpan di penyimpanan ekstensi. uBlock sudah punya izin `<all_urls>` dan `webRequestBlocking`, jadi jika uBlock disusupi, penyerang juga bisa mengubah DNS melalui Sluice. Ini harus dimitigasi sebelum integrasi dibuat.

---

## 2. Fakta dari uBlock Origin (diverifikasi di kode)

### 2.1 Dua build

| Build | Manifest | Lokasi | Catatan |
|---|---|---|---|
| uBO (penuh) | MV2 | `platform/chromium/manifest.json` | Pakai `webRequest` + `webRequestBlocking`, background page |
| uBO Lite | MV3 | `platform/mv3/chromium/manifest.json` | Pakai `declarativeNetRequest`, service worker, tanpa `webRequestBlocking` |

Keduanya meminta `<all_urls>`. Di MV2, izinnya diberikan lewat `permissions`. Di MV3, lewat `host_permissions`.

### 2.2 Titik intersepsi permintaan

- MV2: `src/js/traffic.js:56` (`onBeforeRequest`), didaftarkan lewat `platform/common/vapi-background.js:1169`.
- Aturan dinamis per-domain (yang diatur lewat popup): `src/js/dynamic-net-filtering.js`, dengan `DynamicHostRuleFiltering` dan `lookupRuleData(src, des, type)` di baris 348.
- Aturan kustom (`dyna-rules`): `src/js/dyna-rules.js`, yang menyimpan teks aturan di penyimpanan lokal.

### 2.3 Jaringan keluar

- Satu-satunya pengambilan data ke internet adalah **unduhan daftar filter** lewat `assets.fetch` (`src/js/assets.js:243`). URL-nya dikonfigurasi pengguna atau berasal dari daftar bawaan.
- Tidak ditemukan pengiriman telemetri ke host tetap. Literal `https://github.com` di kode adalah tautan dokumentasi, bukan endpoint runtime.
- `chrome.storage.sync` dan `storage.managed` tidak dipakai di `src/js`.

### 2.4 Yang tidak bisa dilakukan uBO

- uBO **tidak** mengekspos event "permintaan diblokir" ke halaman eksternal. Log-nya ada di UI logger internal.
- uBO Lite (MV3) tidak punya intersepsi per-permintaan seperti MV2. Ia hanya tahu aturan statis yang cocok lewat `declarativeNetRequest`, sehingga pencatatan per-permintaan terbatas.
- Fitur uBO yang tidak punya padanan di DNS: filter kosmetik (CSS), scriptlet, element picker, dan pemblokiran berdasarkan path URL. Sluice hanya melihat nama host. Sluice tidak bisa menggantikan fitur-fitur ini, jadi keduanya saling melengkapi.

---

## 3. Fakta dari Sluice (diverifikasi di kode)

### 3.1 Autentikasi

| Mekanisme | Lokasi | Ramah untuk ekstensi? |
|---|---|---|
| Cookie sesi `agh_session`, `HttpOnly`, `SameSite=Lax` | `internal/home/authhttp.go:236–241` | **Tidak.** Ekstensi berada di origin lintas-situs, cookie Lax tidak terkirim |
| Basic auth | `internal/home/authhttp.go:506`, `userFromRequestBasicAuth` (baris 557) | **Ya**, jika ekstensi mengirim header `Authorization` sendiri |
| Login `POST /control/login` | `internal/home/authhttp.go:292` | Hanya untuk mendapatkan cookie, jadi tidak dipakai |

Basic auth adalah jalur yang dipakai di tahap pertama, dan harus diverifikasi di Chrome dan Firefox (lihat §6).

### 3.2 CORS

- `internal/home/control.go:423–434` hanya mengizinkan origin `http://<Host>`. Tidak ada CORS untuk `chrome-extension://` atau `moz-extension://`.
- Ekstensi dengan `host_permissions` untuk `127.0.0.1` biasanya bisa membaca respons tanpa CORS. Ini harus diuji di kedua browser.

### 3.3 Endpoint yang relevan

Semua path di bawah `/control`:

| Endpoint | Metode | Fungsi | Dipakai untuk |
|---|---|---|---|
| `/filtering/status` | GET | Membaca daftar filter dan `user_rules` | Membaca aturan sebelum menulis |
| `/filtering/set_rules` | POST | **Mengganti seluruh** `UserRules` (`internal/filtering/http.go:344–362`) | Menulis aturan gabungan |
| `/access/set` | POST | Mengatur allowlist klien dan daftar blokir layanan | Opsional |
| `/querylog/stream` | GET | SSE, entri query log baru (M1) | Umpan balik ke popup |
| `/status` | GET | Cek koneksi dan autentikasi | Tombol uji koneksi |

Path `/filtering/set_rules` dan `/filtering/status` terdaftar di `internal/filtering/http.go:751–757` dan terdokumentasi di `openapi/openapi.yaml` (baris 1033 dan 1131).

### 3.4 Batas ukuran body

`limitRequestBody` (`internal/home/middlewares.go`) memberi batas lebih besar hanya untuk `/control/access/set` dan `/control/filtering/set_rules`. Ini relevan karena daftar aturan kustom bisa besar.

---

## 4. Arah integrasi

Ada tiga arah. Tiap arah dinilai dari nilai, biaya, dan risiko.

| Arah | Alur | Nilai | Biaya | Risiko | Rekomendasi |
|---|---|---|---|---|---|
| **A. uBO → Sluice** | Pengguna menekan blokir/izinkan di popup uBO, lalu ekstensi menambahkan `||domain^` atau `@@||domain^` ke aturan kustom Sluice | Tinggi: keputusan dari browser berlaku untuk semua perangkat di jaringan | Sedang: butuh Basic auth dan read-modify-write | Sedang: kredensial admin tersimpan | **Tahap 1** |
| **B. Sluice → uBO** | Ekstensi menampilkan entri query log Sluice (diblokir oleh DNS) di popup | Sedang: pengguna melihat blokir dari perangkat lain | Sedang: SSE dari `querylog/stream`, dan CORS harus diuji | Rendah | Tahap 2 |
| **C. Sluice menyajikan daftar filter untuk uBO** | uBO berlangganan ke URL daftar yang dibangkitkan Sluice | Rendah: uBO sudah bisa mengunduh daftar sendiri | Tinggi: endpoint baru di Sluice | Rendah | **Tidak direkomendasikan** |

### 4.1 Arah A: rincian

Alur yang disarankan:

1. Pengguna memasukkan URL Sluice dan kredensial di halaman opsi ekstensi.
2. Ekstensi menguji koneksi lewat `GET /control/status` dengan header `Authorization: Basic ...`.
3. Saat pengguna menekan "blokir domain" di popup:
   1. `GET /control/filtering/status`, ambil `user_rules`.
   2. Tambahkan baris `||domain^` jika belum ada. Jangan tambahkan duplikat.
   3. `POST /control/filtering/set_rules` dengan `{"rules": [...]}` berisi seluruh daftar.
4. Untuk "izinkan", tambahkan `@@||domain^`, dan hapus `||domain^` jika ada.
5. Tangani error: 401 berarti kredensial salah, 403 berarti belum ada user, dan kegagalan jaringan ditampilkan di popup.

Catatan penting:
- **Read-modify-write tidak atomik.** Dua perubahan cepat bisa saling menimpa. Solusi: antrian per-ekstensi (satu permintaan tulis dalam satu waktu) dan verifikasi ulang setelah tulis.
- Aturan yang sudah ditulis manual oleh pengguna di Sluice harus tetap ada. Ekstensi hanya menambah baris miliknya sendiri, dan menandainya dengan komentar, misalnya `! added-by: uBlock Origin`, supaya bisa dihapus tanpa menyentuh aturan lain.

---

## 5. Risiko dan mitigasi

| # | Risiko | Dampak | Mitigasi | Status |
|---|---|---|---|---|
| R1 | Kredensial admin disimpan di penyimpanan ekstensi | Siapa pun yang membaca penyimpanan ekstensi bisa mengendalikan DNS | Jangan simpan kata sandi admin. Gunakan **akun terbatas** atau token khusus. Sluice belum punya token dengan cakupan terbatas, jadi ini perlu dibangun dulu | **Terbuka, blocker** |
| R2 | uBO disusupi, lalu DNS diubah lewat Sluice | Perangkat seluruh jaringan terdampak | Sama dengan R1. Ekstensi harus meminta izin per-aksi, tidak otomatis | Terbuka |
| R3 | `set_rules` menimpa aturan lain | Aturan manual pengguna hilang | Read-modify-write, dan tandai baris milik ekstensi | Dirancang |
| R4 | Dua tulis bersamaan | Race condition | Antrian tulis per-ekstensi | Dirancang |
| R5 | Cookie SameSite=Lax tidak terkirim | Login via cookie gagal | Pakai Basic auth | Dirancang, perlu diuji |
| R6 | CORS memblokir respons | Ekstensi tidak bisa membaca status | Pastikan `host_permissions` untuk `127.0.0.1`, dan uji | Perlu diuji |
| R7 | Sluice dibuka ke jaringan (bukan lokal) | Basic auth dikirim lewat HTTP biasa | Ekstensi hanya boleh memakai `127.0.0.1` atau alamat yang diizinkan pengguna, dan peringatan jika HTTP tanpa TLS | Dirancang |
| R8 | uBO Lite (MV3) tidak punya event per-permintaan | Fitur B tidak penuh di MV3 | Batasi fitur B ke build MV2 | Dicatat |
| R9 | Fork uBO tertinggal dari upstream | Perbaikan keamanan terlambat | Rutin tarik dari `upstream`, dan jaga perubahan integrasi tetap kecil dan terpisah | Dicatat |

### 5.1 Blocker utama

**R1 belum bisa diselesaikan tanpa perubahan di Sluice.** Sluice hanya punya akun admin. Untuk integrasi yang aman, Sluice perlu token atau akun dengan cakupan terbatas, misalnya hanya boleh `GET /filtering/status` dan `POST /filtering/set_rules`. Ini termasuk pekerjaan M-baru di roadmap.

Sebelum ada token terbatas, satu-satunya jalan adalah Basic auth dengan akun admin, dan itu tidak direkomendasikan untuk dipakai di luar pengujian lokal.

---

## 6. Yang belum diverifikasi

- **Basic auth dari ekstensi** belum diuji di Chrome dan Firefox. Perlu dipastikan bahwa `Authorization` lolos tanpa preflight yang gagal.
- **Pembacaan respons tanpa CORS** dari background page belum diuji.
- **Semantik `set_rules`** dibaca dari kode, belum diuji langsung dengan data nyata.
- Tidak ada pengujian di browser. Audit ini murni membaca kode.

---

## 7. Rekomendasi dan langkah berikutnya

1. **Keputusan dulu:** apakah Sluice perlu token dengan cakupan terbatas. Ini blocker untuk arah A.
2. **Tahap 1 (setelah keputusan):** tambahkan token terbatas di Sluice, dengan dua izin: baca dan tulis aturan kustom. Dokumentasikan di `openapi/openapi.yaml`.
3. **Tahap 2:** prototipe ekstensi di `uBlock/` dengan satu fitur: tombol "blokir di Sluice" di popup, hanya untuk build MV2.
4. **Verifikasi:** uji Basic auth, CORS, dan read-modify-write di Chrome dan Firefox, lalu catat hasilnya di log progres.
5. **Tahap 3:** arah B (umpan query log di popup), setelah tahap 1 stabil.

Tidak disarankan memulai dengan arah C.

---

## 8. Hubungan dengan dokumen lain

- Risiko baru R1–R9 belum masuk [03-risk-register.md](03-risk-register.md). Perlu ditambahkan.
- Pekerjaan integrasi belum masuk [01-roadmap.md](01-roadmap.md). Perlu ditambahkan setelah keputusan token.
- Log di [02-progress-log.md](02-progress-log.md) dicatat untuk sesi audit ini.
