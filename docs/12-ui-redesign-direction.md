# 12 — Arah rombak UI profesional (Material 3 + Fluent 2 + Observability)

Tanggal: 2026-10-24. Objek: `adguard-next/`. Melengkapi [09](09-ui-ux-audit.md) dan [11](11-master-spec-gap-audit.md).

## Temuan nyata sebelum merombak

| Gejala | Penyebab terverifikasi | Status |
|---|---|---|
| Halaman Insights tampak kosong | Statistik disimpan 1 hari (`statistics.interval: 1d` di config). Perbandingan 24 jam butuh 48 jam data. Backend lalu mengirim periode sebelumnya kosong, dan `changePct` mengembalikan 0, jadi UI menampilkan "+0.0%" tanpa penjelasan | Diperbaiki: banner retensi, "no earlier data" menggantikan 0% palsu. Tes `compare.test.ts` |
| Nilai "salah/rusak" di banyak halaman | Belum direproduksi: instalasi live butuh login dan saya tidak memasukkan kredensial. Perlu daftar halaman + tangkapan layar dari Anda | Terbuka |
| Upstream gagal | Log live: DoH `9.9.9.10` dan DNSCrypt Quad9 gagal berulang (`exchange failed`). Ini masalah jaringan/konfigurasi, bukan UI | Terbuka, perlu dicek |

## Cara tiga bahasa desain dipakai (dan yang dihindari)

| Sumber | Dipakai di Sluice | Tidak dipakai |
|---|---|---|
| Material 3 | Token warna semantik, permukaan tonal, state interaktif, dark mode | Semua kontrol berbentuk pil, kartu besar untuk tiap informasi |
| Fluent 2 | Command bar per halaman, menu kontekstual, navigasi keyboard, density control | Meniru gaya Windows penuh |
| Observability | Rentang waktu bersama, filter yang sama di semua halaman, tabel padat, drill-down metrik → log | Puluhan grafik tanpa pertanyaan yang dijawab |

## Ide tambahan yang berguna (bukan hiasan)

1. **Satu rentang waktu global** di header, dipakai Dashboard, Statistics, Query Log, Insights. Dibatasi oleh retensi nyata dan menampilkannya ("data tersedia 24 jam").
2. **Drill-down metrik → log.** Klik batang "diblokir" membuka Query Log dengan filter dan rentang yang sama, dan filter tampil sebagai chip yang bisa dilepas.
3. **Pertanyaan di atas grafik.** Tiap panel memuat satu pertanyaan ("Siapa paling banyak diblokir jam ini?") dan satu jawaban ringkas. Panel tanpa pertanyaan dihapus.
4. **Status data eksplisit.** Setiap angka punya cap waktu pembaruan dan label *stale* bila polling gagal. Tidak ada angka tanpa sumber.
5. **Keadaan "belum cukup data" sebagai warga kelas satu**, seperti perbaikan Insights di atas. Ini mencegah halaman terlihat rusak.
6. **Ringkasan kesehatan jujur** di header: DNS listener, upstream (dari uji nyata), konfigurasi tersimpan vs diterapkan. Tanpa skor.
7. **Tabel padat dengan baris tinggi konstan**, angka tabular, kolom tetap, dan panel detail di kanan pada layar lebar.
8. **Command bar per halaman** (aksi utama, sekunder, overflow) menggantikan tombol ikon yang tersebar.
9. **Audit jarak dan tipografi lewat token saja.** Satu tes yang gagal bila ada warna/radius/jarak di CSS di luar token.
10. **Uji visual nyata** di 1440/1024/390 px, terang dan gelap, sebelum tiap fase dianggap selesai.

## Urutan kerja yang diusulkan

1. Kumpulkan daftar halaman yang tampak salah (butuh login atau tangkapan layar Anda).
2. Satu rentang waktu global + chip filter bersama.
3. Command bar per halaman dan tabel padat (Query Log lebih dulu).
4. Drill-down metrik → log.
5. Audit token otomatis + uji visual.
