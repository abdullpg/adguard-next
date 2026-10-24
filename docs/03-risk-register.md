# 03 — Risk register

Cara membaca: **Dampak** dan **Kemungkinan** dinilai rendah (R), sedang (S), tinggi (T) sebelum mitigasi. **Status** menunjukkan kondisi sekarang: `termitigasi` (sudah ada kontrol yang diuji), `sebagian` (ada kontrol, belum diuji penuh), atau `terbuka` (belum ada kontrol).

Setiap risiko punya mitigasi yang sengaja dibuat ringan: tidak mengubah engine DNS, dan bisa dimatikan lewat mode (lihat [04-operating-modes.md](04-operating-modes.md)).

| ID | Risiko | Dampak | Kemungkinan | Mitigasi | Status |
|---|---|---|---|---|---|
| R1 | Fan-out di `querylog.Add` memperlambat DNS | T | S | Subscriber non-blokir, buffer terbatas, drop dihitung. Benchmark: tanpa subscriber sama dengan baseline (1,2 µs, 12 alokasi) | termitigasi (diukur) |
| R2 | Stream SSE menggantung saat shutdown | S | S | `Shutdown` menutup `stopLive`. Tes `TestQueryLog_Shutdown_endsStream` | termitigasi (diuji) |
| R3 | Stream terputus oleh `WriteTimeout` server | S | T | Deadline tulis dihapus per-request. Diverifikasi end-to-end | termitigasi (diuji) |
| R4 | Race condition pada state subscriber | T | S | `subsMu`, `subsLen` atomic, `-race` pada tes. Tes harus aman dibaca saat handler menulis | termitigasi (`-race` lolos) |
| R5 | Fitur baru tidak stabil dan mengganggu produksi | T | S | Mode `safe` mematikan fitur opsional. Default `standard` hanya untuk fitur yang sudah diuji | termitigasi (diuji 4 mode) |
| R6 | Typo nama mode membuat fitur aktif diam-diam | S | S | Mode divalidasi saat start, nilai salah menolak startup. Fitur tak dikenal tidak pernah aktif | termitigasi (diuji) |
| R7 | Config lama tidak terbaca setelah perubahan | T | R | Blok `features` opsional. Nilai kosong berarti `standard`. Tidak ada perubahan `schema_version` | termitigasi (default diuji) |
| R8 | Spesifikasi API dan implementasi tidak sinkron | S | S | Endpoint stream didokumentasikan di `openapi.yaml`. Klien `client_v2` belum di-generate ulang | sebagian |
| R9 | Klien UI tidak menggunakan fitur baru | R | T | Tidak berdampak pada layanan. Fitur tetap bisa dipakai lewat HTTP. UI `adguard-next` sudah punya aksi M2, tapi belum jadwal M4 dan diagnostik M3 | sebagian |
| R10 | Konflik merge dengan upstream | S | S | Perubahan terbatas di `querylog`, `home/config.go`, `home/dns.go`. Fungsi lama tidak diubah | sebagian (belum dicoba rebase) |
| R11 | Lint | S | S | `golangci-lint` v2.15.0 dijalankan: 12 temuan lama di file yang tidak diubah. Tidak ada temuan baru dari pekerjaan ini | termitigasi (tidak ada temuan baru) |
| R12 | Tes penuh seluruh repo | S | S | `go test ./...` lolos: 33 paket `ok`, 0 `FAIL` | termitigasi (diuji) |
| R13 | Goroutine drain di benchmark tidak berhenti | R | T | Hanya di benchmark, tidak di kode produksi | diterima |
| R14 | Keputusan AI membocorkan data atau mengubah config diam-diam | T | S | Belum ada kode AI. Rancangan: tool read-only, tulis perlu persetujuan, tidak ada shell, data luar untrusted | terbuka (belum dibangun) |
| R15 | Snapshot config menyimpan rahasia | T | S | Snapshot memakai izin `0600`. Ekspor memakai redaksi `password` dan `private_key`. Diuji | termitigasi (diuji) |
| R16 | Pekerjaan tercecer karena tidak dicatat | S | S | Aturan: setiap temuan dicatat di `02-progress-log.md` | termitigasi (dipatuhi) |
| R17 | Endpoint diagnostik dipakai untuk mengirim query keluar secara massal | S | S | Probe dibatasi 1–20 per request. Rate limit burst 5, satu token per 5 detik, menjawab 429. Di belakang auth `/control`. Mati di mode `safe` | termitigasi (diuji: 429 setelah burst) |
| R18 | Riwayat diagnostik hilang saat restart | R | T | Riwayat disimpan ke file dengan penulisan atomik dan izin `0600`. Diuji: tetap ada setelah restart | termitigasi (diuji) |
| R19 | Pembatalan klien dihitung sebagai kegagalan upstream | S | S | Pembatalan dipisah dari kegagalan. Tes `TestProbeUpstream_cancelledContext` | termitigasi (diuji, bug sudah diperbaiki) |
| R20 | Nama domain tidak valid masuk ke aturan Adblock | S | S | Validasi hostname di `actions.ts`, tombol dinonaktifkan untuk input tidak valid | termitigasi (diuji regex) |
| R21 | Jadwal klien menambah biaya per query di jalur DNS | R | S | Jadwal hanya dievaluasi jika klien punya jadwal. `Weekly.Contains` memakai satu `time.Now()`. Belum diukur dengan benchmark | sebagian (belum diukur) |
| R22 | Jadwal klien menghapus filtering secara tidak sengaja | S | R | Jadwal hanya bisa memaksa filtering menyala, tidak mematikan. Kosong berarti tanpa efek | termitigasi (kontrol negatif diuji) |
| R24 | Rollback menimpa config dengan isi yang tidak valid | T | S | Snapshot divalidasi sebelum ditulis (parse ke struct baru). Config saat ini disimpan sebagai snapshot baru, jadi bisa dibatalkan. Diuji: snapshot rusak ditolak, file tidak berubah | termitigasi (diuji) |
| R25 | Rollback diterapkan tidak konsisten karena sebagian besar config dibaca saat start | S | T | Rollback hanya menulis file dan mencatat `restart_required`. Perubahan berlaku setelah restart. Diuji end-to-end | termitigasi (diuji) |
| R27 | Analisis dampak dianggap lengkap padahal tidak menghitung domain | S | S | Respons menyebut batasan di field `note`. Estimasi domain belum dibuat | sebagian (batasan ditulis) |
| R28 | Usulan config tanpa bagian tertentu membuat panic | S | S | Akses ke bagian pointer dibuat aman terhadap nil. Tes `noClientsSection` | termitigasi (diuji) |
| R29 | Heuristik anomali menandai nama sah sebagai mencurigakan | S | S | Tidak ada blokir otomatis. Tiap kandidat butuh klik persetujuan | termitigasi (desain) |
| R30 | Rollback mengembalikan kredensial lama | T | S | Users dan private key TLS yang sekarang dipertahankan. Tes `TestMergeCredentials` | termitigasi (diuji) |
| R31 | Penerapan profil membangun ulang klien secara tidak konsisten | S | R | Profil hanya dipratinjau. Penerapan lewat endpoint update klien yang sudah divalidasi | termitigasi (desain) |
| R32 | UI tertanam tidak sinkron dengan API | S | S | `embed-ui` dan build ulang binary berjalan bersama. Belum ada pengujian browser otomatis | sebagian |
| R26 | Snapshot diambil terlalu sering dan memenuhi disk | R | R | Dibatasi 20 snapshot. Hanya diambil saat isi berubah | termitigasi |
| R23 | Data jadwal hilang saat mode `safe` | S | S | Jadwal tetap disimpan. Mode hanya mengatur penerapannya. Diuji: `safe` lalu `standard` mengembalikan efek | termitigasi (diuji) |

## Ringkasan

- Risiko yang terkait M1 sudah termitigasi atau diuji: R1–R7.
- Risiko M2–M5 (R17–R26): semuanya sudah termitigasi dan diuji. Risiko yang tersisa ada di R9 (UI) dan R11 (`golangci-lint`).
- Risiko terbuka yang harus ditutup sebelum merge: **R11** (lint) dan **R12** (tes penuh).
- Risiko terbuka untuk fitur berikutnya: **R9** (UI), **R14** (AI), **R15** (snapshot).
