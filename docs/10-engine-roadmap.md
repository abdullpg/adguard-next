# 10 — Fitur engine DNS dan spesifikasi konsol: penilaian terhadap kode nyata

Dasar: kode di `Adguardhome/` (fork AdGuard Home, `dnsproxy v0.86.0` sebagai modul eksternal). Tidak ada yang di bawah ini sudah diimplementasikan kecuali bila tertulis "ada".

## Fakta yang menentukan urutan kerja
- **Filtering terjadi di pipeline AGH, di luar cache dnsproxy** (`processFilteringBeforeRequest` / `processFilteringAfterResponse`). Cache global hanya menyimpan jawaban upstream mentah, jadi kebijakan klien B tidak terlewati oleh cache klien A.
- **Klien dengan upstream sendiri memakai cache terpisah** (`proxy.CustomUpstreamConfig.cache`). Isolasi antar jalur upstream sudah ada secara konstruksi.
- **Serve-stale sudah ada**: `cache_optimistic`, `cache_optimistic_answer_ttl`, `cache_optimistic_max_age`. Keterbatasan di dnsproxy: cache khusus-klien belum mendukung optimistic (TODO di dnsproxy).
- **Rate limit per IP sudah ada** (`ratelimit`, subnet, whitelist) dan `max_goroutines`. **Fallback DNS** global ada (`fallback_dns`). Routing per domain ada lewat `[/domain/]upstream`; per klien lewat upstream klien.
- **Tidak ada single-flight** di `proxy`/`upstream` dnsproxy.
- Perubahan di dalam cache/proxy berarti memodifikasi dnsproxy (fork atau `replace` di `go.mod`), bukan menambah kode di Sluice.

## Penilaian per usulan
| # | Usulan | Status nyata | Celah yang bisa dibuktikan dengan tes |
|---|---|---|---|
| A | Policy-aware routing + isolasi fallback | Sebagian: per-domain, per-klien, fallback global | Fallback global bisa mengirim query yang seharusnya privat ke resolver publik. Perlu: fallback per kebijakan/per aturan (`fallback_dns` yang terikat ke aturan upstream), dan tes bahwa query ke upstream privat yang gagal TIDAK jatuh ke fallback publik. Perlu memeriksa bagaimana dnsproxy memilih fallback sebelum mengubah apa pun. |
| B | Policy-isolated cache | Isolasi sudah ada secara arsitektur (lihat di atas) | Belum ada tes yang membuktikannya. Pekerjaan yang masuk akal: tes integrasi dua klien (satu terfilter) dengan cache hangat, dan tes CNAME/NXDOMAIN/TTL. Tidak perlu mengubah kunci cache. |
| C | Serve-stale | Ada (optimistic cache) | Belum ada metrik yang membedakan fresh hit / stale / kegagalan upstream, dan belum terlihat di UI. Pekerjaan: field `cached`/`stale` di query log + panel di DNS performance; kontrol di halaman DNS (draft/apply). |
| D | Coalescing + overload | Rate limit per IP dan `max_goroutines` ada; single-flight tidak | Perlu diukur dulu: apakah burst query identik benar-benar menghasilkan banyak permintaan upstream (tes dengan upstream palsu yang menghitung panggilan). Hanya bangun bila terbukti. Berada di dnsproxy. |
| E | Policy compiler + versi atomik | Engine urlfilter sudah mengompilasi daftar dan menukar engine di bawah kunci | Yang belum ada: deteksi konflik terbukti sebelum apply (sebagian sudah di Rule Impact Lab: duplikat dan blokir-vs-pengecualian) dan versi kebijakan yang terlihat. Jangan menjanjikan kompleksitas sebelum diukur dengan daftar nyata. |
| F | Response integrity | Sebagian besar sudah ditangani dnsproxy/miekg | Belum diaudit. Mulai dari audit, bukan penulisan: cek ID/pertanyaan, truncation fallback ke TCP, batas CNAME. Tambah hanya untuk celah yang terbukti. |
| G | Privacy-aware lifecycle | Sebagian: `anonymize_client_ip`, retensi log dan statistik, ignore list | Celah: penghapusan menyeluruh (`activity.db`, agregat negara, snapshot) belum terkait ke satu kebijakan retensi; `activity.db` kini menyimpan domain+klien 30 hari terlepas dari retensi query log. Ini celah nyata dan bisa dites. |
| H | Scheduler resolusi | dnsproxy punya mode upstream (load balance, parallel, fastest) dan timeout | Circuit breaker, adaptive timeout, backpressure belum ada; berada di dnsproxy. Bagian yang berdiri sendiri: tampilan kesehatan per upstream (sudah ada di Diagnostics). |

## Saran urutan (nilai tinggi, risiko rendah, bisa dibuktikan)
1. **G (privasi/retensi)**: celah nyata di kode Sluice sendiri. `activity.db` mengabaikan retensi query log dan anonimisasi IP.
2. **C (metrik serve-stale) + kontrol di UI**: fitur sudah ada, tinggal terlihat dan dapat dikonfigurasi dengan pola apply aman.
3. **B (tes isolasi cache)**: murni tes, tanpa perubahan perilaku.
4. **A (isolasi fallback)** setelah membaca perilaku fallback dnsproxy: ini perubahan keamanan sehingga perlu desain tertulis dan persetujuan.
5. **D, H, E, F**: hanya setelah ada pengukuran yang menunjukkan masalah. D dan H menyentuh dnsproxy.

## Spesifikasi konsol (master UI/UX): status
- Sudah: token dan tema terang/gelap divalidasi kontras oleh tes; shell dan sidebar (grup, indikator aktif meluncur, minimize); breadcrumb dan subjudul; command palette Ctrl+K; density; pola draft/apply untuk DNS, Encryption, Custom rules, Blocked services, Clients; dashboard, query log dengan drill-down dan konteks blokir, Statistics (termasuk negara tujuan), Traffic, DNS performance, Command Center, Config & backup (snapshot, diff, rollback); reduced-motion; banner kini bernada (info/sukses/galat).
- Belum: pembagian kode per rute (bundle satu berkas ±150 kB), virtualisasi tabel besar, sistem popover/menu bersama dan date-range picker, pusat notifikasi dengan deduplikasi dan acknowledge, ringkasan teks aksesibel untuk semua grafik, audit responsif di 1024/768/390 px dan pengecekan fokus-ke-dialog yang menyeluruh, lebar sidebar 248/68 px dan header 60–68 px persis spesifikasi.
- Tidak didukung backend saat ini: Alerts terpusat, impor/restore konfigurasi, decision trace internal.
