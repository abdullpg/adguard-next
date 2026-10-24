# 06 — Tutorial: langkah pertama dengan Sluice

Tutorial ini memandu dari instalasi yang sudah berjalan sampai memakai fitur-fitur baru. Asumsi: server berjalan di `http://127.0.0.1:3000` dan DNS di port `5353` (sesuai panduan instalasi). Ganti dengan alamat dan port kamu.

Setiap langkah ada cara melakukannya lewat **UI** dan lewat **API (curl)**. Langkah yang sudah diuji ditandai (uji).

---

## Langkah 1 — Masuk dan lihat dashboard

1. Buka `http://127.0.0.1:3000/`. Login dengan akun admin yang dibuat saat instalasi.
2. Dashboard menampilkan: status proteksi, jumlah query, jumlah diblokir, rasio blokir, grafik, dan daftar domain teratas. Angka kosong berarti belum ada query.

---

## Langkah 2 — Arahkan perangkat ke server

Agar query dari perangkat lewat Sluice, atur DNS perangkat ke alamat server (dan port jika bukan 53).

- **Router:** atur DNS di pengaturan DHCP router ke IP server. Ini cara paling mudah untuk seluruh rumah.
- **Satu perangkat:** atur DNS manual di perangkat. Contoh Windows: `Settings → Network → Hardware properties → DNS server assignment`. Jika port bukan 53, perangkat tidak bisa memakai port non-standar. Gunakan port 53, atau pakai DNS-over-HTTPS / DNS-over-TLS (lihat dokumentasi AdGuard Home untuk detailnya).

Uji dari perangkat, lalu lihat query muncul di halaman Query log.

---

## Langkah 3 — Query log dan "kenapa diblokir?" (M2)

1. Buka **Query log**. Setiap baris: waktu, klien, domain, tipe, jawaban, dan status (Blocked, Allowed, Cached).
2. Klik baris domain yang diblokir. Panel detail menampilkan alasannya (misalnya "Blocked by a filter rule") dan aturan yang cocok.
3. Klik **Allow domain** untuk membuat pengecualian. Aturan `@@||domain^` ditambahkan. Klik **Block domain** untuk kebalikannya. Aturan lawannya dihapus otomatis.

API (uji):

```bash
# Ambil query terbaru
curl -s -b jar.txt "http://127.0.0.1:3000/control/querylog?limit=5"
```

Login dulu dan simpan cookie: `curl -s -c jar.txt -H 'Content-Type: application/json' -d '{"name":"admin","password":"..."}' http://127.0.0.1:3000/control/login`.

---

## Langkah 4 — Pantau query live (M1)

Dengan mode `standard`, query log bisa didengarkan secara langsung lewat server-sent events:

```bash
curl -N -b jar.txt http://127.0.0.1:3000/control/querylog/stream
```

Setiap query baru muncul sebagai event `entry`. Event `dropped` muncul jika klien terlalu lambat. Di UI, halaman ini belum memakai stream (lihat batasan di log progres).

---

## Langkah 5 — Jadwal filtering per klien (M4)

Tujuannya: memaksa filtering aktif untuk klien tertentu di jam tertentu, misalnya jam tidur anak.

Yang sudah ada di UI: switch **Always filter (on every day, all day)** di form edit klien. Saat switch aktif, filtering dipaksa menyala sepanjang waktu untuk klien itu. Uji: buat klien, aktifkan switch, simpan, lalu lihat `filtering_schedule` ada di `GET /control/clients`.

**Belum ada di UI:** rentang jam per hari. Itu bisa dibuat lewat API atau YAML:

Buat klien dulu (sekali saja), lalu atur jadwalnya:

```bash
# 1. Buat klien (lewat /clients/add)
curl -s -b jar.txt -H 'Content-Type: application/json' \
  -d '{"name":"anak","ids":["192.168.1.44"],"use_global_settings":false,"filtering_enabled":false}' \
  http://127.0.0.1:3000/control/clients/add

# 2. Atur jadwal (lewat /clients/update, perlu seluruh objek klien)
curl -s -b jar.txt -H 'Content-Type: application/json' \
  -d '{"name":"anak","data":{"name":"anak","ids":["192.168.1.44"],"use_global_settings":false,"filtering_enabled":false,"filtering_schedule":{"time_zone":"Local","mon":{"start":75600000,"end":82800000},"tue":{"start":75600000,"end":82800000}}}}' \
  http://127.0.0.1:3000/control/clients/update
```

Jika klien sudah ada, cukup langkah 2.

Angka dalam milidetik dari awal hari: `75600000` = 21:00, `82800000` = 23:00. Hari yang tidak disebut tidak punya rentang (tidak ada efek).

Uji efeknya: query ke domain yang diblokir dari perangkat itu saat jadwal aktif harus `Blocked`. Di luar jam, `NotFiltered`.

---

## Langkah 6 — Diagnostik resolver (M9)

Halaman **Diagnostics** menjalankan empat cek terhadap satu upstream:
- **IPv4 answer:** `example.org` A harus dijawab.
- **IPv6 answer:** AAAA. Tidak ada data tetap dianggap sukses.
- **DNSSEC valid answer:** nama yang ditandatangani harus lolos.
- **DNSSEC validation:** nama yang salah tanda tangan harus SERVFAIL. Jika tidak, resolver tidak memvalidasi DNSSEC (peringatan).

Di uji coba, upstream `9.9.9.9` mengembalikan `NOERROR` untuk nama uji DNSSEC yang salah, sehingga cek validasi memberi peringatan. Itu hasil nyata, bukan bug UI. Upstream lain bisa berbeda.

API (uji):

```bash
curl -s -b jar.txt -H 'Content-Type: application/json' -d '{"upstream":"9.9.9.9"}' \
  http://127.0.0.1:3000/control/diagnostics/resolver
```

Ukuran latensi: di halaman yang sama, **Measure 5 times** menjalankan lima probe dan menampilkan median serta p95. Riwayat tersimpan dan tetap ada setelah restart.

---

## Langkah 7 — Insights: perbandingan dan anomali (M7, M8)

Buka **Insights**:
- **Perbandingan periode:** periode sekarang dibandingkan dengan periode sebelumnya yang sama panjangnya (1 jam atau 24 jam). Ada perubahan query, diblokir, rasio blokir, dan domain yang baru atau hilang dari daftar teratas.
- **Anomali:** dua jenis.
  - *Newly among the most blocked:* domain baru masuk daftar teratas yang diblokir.
  - *Name looks generated:* nama yang terlihat dibuat mesin (acak dan panjang).

Tombol **Block** menambahkan aturan block setelah kamu klik. Tidak ada yang diblokir otomatis. **Dismiss** menyembunyikan kandidat di layar ini saja (tidak menyimpan keputusan).

Catatan: anomali adalah heuristik. Nama CDN atau nama acak yang sah bisa muncul. Periksa sebelum memblokir.

---

## Langkah 8 — Config: ekspor, snapshot, dan rollback (M5, M6, M7)

Buka **Config**.

1. **Export:** unduh `AdGuardHome.yaml`. Password dan private key TLS diganti `<redacted>`, jadi aman dibagikan atau disimpan di Git.
2. **Snapshots:** setiap perubahan config menyimpan versi sebelumnya. Daftar terbaru di atas.
3. **Compare with now:** menampilkan perbedaan antara snapshot itu dan config sekarang: klien yang ditambah atau berubah, daftar filter, aturan kustom, dan pengaturan DNS.
4. **Roll back:** klik sekali, lalu klik konfirmasi. Rollback mempertahankan **user dan private key TLS yang sekarang**, dan hanya mengembalikan pengaturan lain. Perubahan berlaku **setelah restart**.

API (uji):

```bash
curl -s -b jar.txt http://127.0.0.1:3000/control/snapshots
curl -s -b jar.txt "http://127.0.0.1:3000/control/snapshots/diff?from=<id>&to=current"
```

Uji analisis dampak tanpa menyimpan apa pun (uji):

```bash
curl -s -b jar.txt -H 'Content-Type: application/json' \
  -d "$(python3 -c 'import json,sys; print(json.dumps({"config": open("AdGuardHome.yaml").read()}))')" \
  http://127.0.0.1:3000/control/config/impact
```

Perintah ini membaca `AdGuardHome.yaml` lokal dan memeriksa dampak jika file itu dipakai. Tidak ada yang ditulis.

---

## Langkah 9 — Profil kebijakan (M10)

Buka **Profiles**:
1. Buat profil, misalnya `Kids` dengan filtering aktif. Simpan.
2. Di bagian **Preview**, isi nama profil dan daftar klien (dipisah koma), lalu klik **Preview impact**. Hasilnya menunjukkan klien mana yang akan berubah. Tidak ada yang diterapkan.
3. Penerapan dilakukan dari pengaturan masing-masing klien (sama dengan langkah 5).

---

## Langkah 10 — Verifikasi akhir

Jalankan smoke test:

```bash
ADGUARD_PASS='...' docs/tools/smoke-test.sh
```

Harus menampilkan `14 OK, 0 gagal`. Jika ada yang gagal, periksa log server dan mode di `features`.

---

## Cara menguji fitur tanpa merusak instalasi utama

- Gunakan **folder kerja terpisah** (`-w /tmp/agh-test`) dan port berbeda untuk uji coba.
- Sebelum eksperimen besar, catat snapshot terakhir. Jika ada yang salah, rollback lewat UI.
- Mode `safe` mematikan fitur baru tanpa menghapus data. Berguna untuk membandingkan perilaku.
- Simpan hasil uji di log progres dengan format yang sudah ada.
