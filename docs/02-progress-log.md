# 02 — Progress log

Aturan: **setiap pertemuan, temuan, keputusan, dan perubahan dicatat di sini**, sekecil apa pun. Entri terbaru di atas. Format: tanggal, kategori (`temuan` / `keputusan` / `perubahan` / `verifikasi` / `masalah`), dan isi singkat dengan path file.

---

## 2026-12-24 — Upstream v1.0.3, uBlock 1.78.2, cek kebocoran, pasang di Windows

- **temuan**: titik cabang fork adalah commit upstream `fc30c3dd` (15 Oktober 2026, sebelum v1.0.0), dicari dengan mencocokkan blob.
- **perubahan**: merge tiga arah `internal/`, `openapi/`, `go.mod`, `go.sum` ke v1.0.3. Tambahan Sluice dipertahankan (jadwal filter per client, mode fitur, endpoint WARP/iBlock). `internal/arpdb` upstream diganti `default.go`; saringan alamat broadcast/multicast dipindah ke sana.
- **perubahan**: `privacy_browser.go` (secure DNS browser), `PrivacyPage.tsx`, `ublock-theme/build.sh` (uBlock 1.78.2, iBlock 1.4.0).
- **verifikasi**: `go test ./...`, typecheck, 113 tes UI, dan build lolos. Config asli (salinan) termigrasi 34 ke 35, hanya nomor skema yang berubah. `build.sh` versi lama menghasilkan zip identik dengan yang tertanam sebelumnya.
- **masalah (diperbaiki)**: merge menghapus `/blocked_services/list|set` yang dipakai UI; test Go tidak menangkapnya. Ditambah `adguard-next/test/routes.test.ts`.
- **masalah (diperbaiki)**: `parseWarpTunnel` membaca baris judul, bukan baris `HTTP Version`.
- **masalah (diperbaiki)**: uBlock 1.78 tidak lagi mengekspor default mesin filter, sehingga `sluice-report.js` gagal dimuat.
- **verifikasi**: audit ubah-simpan-refresh di instance uji untuk iBlock, Filters, Blocked services, Privacy, DNS, WARP (protokol dan auto connect). Belum diuji: isian teks (rules, rewrites, clients, DHCP, encryption).
- **belum terverifikasi**: iBlock 1.4.0 di browser sungguhan. Otomasi Brave tidak bisa menjalankan versi lama maupun baru, jadi hanya pemeriksaan statis impor yang lolos.
- **catatan uji**: instance uji di Windows tetap bisa menjalankan `warp-cli` asli (tidak bergantung PATH). Audit sempat mengubah protokol dan menyambungkan WARP; sudah dikembalikan. Uji berikutnya jangan sentuh halaman WARP.
- **catatan**: penghitung adapter ikut menghitung trafik lokal (contoh: AudioRelay lewat tethering USB), jadi angka Traffic bisa lebih besar dari pemakaian kuota.
- **ide (belum dibuat)**: pendeteksi pemakaian per aplikasi (`GetAttributedNetworkUsageAsync`) dan batas unggah lewat QoS Windows.
- **cadangan**: sumber sebelum merge di `D:\Projects\sluice-backup-20261224`.

---

## 2026-10-23

### Daftar filter siap pakai dikelompokkan per sumber

- **permintaan**: tambahkan filter sesuai pembagian AdGuard Mobile (resmi AdGuard, pihak ketiga, regional Indonesia, keamanan).
- **temuan (URL)**: semua alamat berikut diuji dengan `curl` dan mengembalikan 200: registry `filter_1/2/11/18/22/30`, AdGuard `filters.adtidy.org/.../2, 3, 11, 14`, `easylist.to` (EasyList dan EasyPrivacy).
- **temuan (tidak ditambahkan)**: AdBlockID tidak punya alamat yang bisa diakses (404 di dua varian path). Malware Patrol tidak diverifikasi sebagai daftar gratis yang stabil. OEM telemetry dan daftar anti-adblock tidak punya sumber yang sudah diverifikasi, jadi tidak dibuat.
- **temuan (artikel)**: beberapa klaim di artikel tidak sesuai kode. Daftar yang dipakai AdGuard Home adalah registry, bukan repo tunggal. Aturan kosmetik (`##`) tidak diterapkan oleh DNS, tetapi juga tidak merusak daftar; tidak ada langkah konversi yang diperlukan.
- **perubahan**: `adguard-next/apps/web/src/pages/filters/components/AddBlocklistForm.tsx`: `PRESETS` diganti `PRESET_GROUPS` (AdGuard, Third-party, Indonesia, Security). Chip dirender per grup dengan label.
- **perubahan**: `adguard-next/apps/web/src/pages/filters/filters.css`: gaya `.add-blocklist__group`.
- **verifikasi**: `pnpm typecheck` lolos untuk `packages/ui`, `packages/api-client`, dan `apps/web`. Build dan uji browser belum dijalankan.
- **status**: belum di-commit.

## 2026-10-22

### Koreksi: setcap tidak cukup, setup pertama lewat sudo

- **temuan (log pengguna)**: service crash-loop dengan `first launch ... must run as administrator`. Log app dan systemd sama. Restart counter sampai 26 sebelum dihentikan.
- **temuan (kode)**: `canBindPrivilegedPorts` (internal/aghnet/net_linux.go) membaca **ambient capability** (`PR_CAP_AMBIENT_IS_SET`) atau uid 0. `setcap cap_net_bind_service=+ep` hanya mengisi file capability, jadi pemeriksaan tetap gagal. Terverifikasi: `getcap` menampilkan `cap_net_bind_service=ep`, tapi `--check-config` dari shell biasa tetap gagal. NoNewPrivs = 0, jadi bukan penyebab.
- **temuan**: user manager systemd tidak punya CAP_NET_BIND_SERVICE, jadi `AmbientCapabilities=` di unit user tidak bisa dipakai.
- **keputusan**: setup pertama lewat `sudo` sekali, lalu `chown` ke user. Setelah ada config, Sluice hanya memakai port 5353 dan tidak butuh hak istimewa.
- **perubahan**: unit `sluice.service` ditambah `StartLimitIntervalSec=300` dan `StartLimitBurst=5` supaya kegagalan tidak loop tanpa henti. Service sudah dihentikan dan dinonaktifkan.
- **dokumen**: `05-install-and-run.md` bagian 10 diperbarui dengan langkah sudo.
- **status**: belum diuji setup `sudo` oleh pengguna. Setup lewat API dan service dengan config sudah diuji sebelumnya.

### Kesiapan binary, UI, autostart, dan kebersihan (sesi terakhir)

- **keamanan (diperbaiki)**: config yang ada tapi tanpa user membuat API kontrol bisa diakses tanpa login (`/control/status` 200). Dibuktikan dari kode (`needsAuthentication` mengembalikan false tanpa user). Sekarang `/control/*` menjawab 403 dalam keadaan itu, kecuali `/control/install/*` (dibutuhkan wizard). Diuji end-to-end: config tanpa user → 403, halaman login tetap 200; alur setup pertama di namespace rootless tetap berhasil (install 200, status 401 setelah setup, login 200). Commit `ef929691`.
- **temuan (VM)**: VM libvirt `linux2024` (ImmortalWRT / OpenWrt fork, disk `/mnt/fd/DATAS/ImmortalWRT/data1.img`) berjalan. Alamat `192.168.1.2` dan `192.168.100.2` ada di bridge `virbr0`. Kemungkinan router atau DNS LAN. **Tidak dimatikan** karena bisa memutus jaringan rumah. Perlu persetujuan eksplisit.
- **autostart**: user service `sluice.service` (systemd user, linger aktif). Binary `~/.local/share/sluice/bin/AdGuardHome`. Data kosong. Service **dinonaktifkan** sampai setup pertama selesai, karena instalasi baru butuh port 53 (hak istimewa). Setup sekali lewat wizard, lalu `systemctl --user enable --now sluice.service`.
- **temuan (uji)**: config minimal dengan `dns.port: 5353` dan `bind_hosts: 127.0.0.1` valid dan lolos `--check-config`, tetapi membuat server berjalan tanpa user (lihat keamanan di atas). Tidak dipakai lagi.
- **kebersihan**: folder uji `sluice/.agh` dihapus (binary uji, data uji dengan hash password test, cookie sesi). Log hasil uji dipindah ke `docs/logs/`. Dua proses vite dari sesi uji dihentikan. Tidak ada kredensial test di dokumen atau kode.
- **dokumen**: `05-install-and-run.md` ditambah bagian 10 (autostart), 11 (keamanan ringkas), dan catatan VM.
- **verifikasi**: `go vet ./...` lolos, `staticcheck ./internal/...` lolos, `go test ./...` lolos (33 `ok`, 0 `FAIL`).
- **belum diuji**: setup dengan `setcap` (perlu sudo), Windows, macOS, server systemd (root), Docker.

### Commit tercatat, pemisahan repo, dan M7–M14 (sekali jalan)

- **commit**: `388239a1` untuk M1–M6 di `master` repo fork. Commit berikutnya berisi M7–M14 dan perbaikan keamanan (lihat di bawah).
- **pemisahan dari repo global**: `/sluice/` ditambahkan ke `.gitignore` di `/mnt/second-brain-projects`, mengikuti pola proyek yang sudah ada. Efeknya: `sluice/` tidak lagi tampil sebagai untracked di repo global. `sluice/Adguardhome` tetap punya git sendiri. Folder lain di `sluice/` (dokumen, `adguard-next`, `form-lab`) sekarang tidak dilacak git mana pun. Ini perlu keputusan lanjutan.

#### Perbaikan dari tinjauan keamanan commit `388239a1`

- **stream log**: kunci anonimisasi sekarang dibaca untuk setiap entri, bukan sekali per stream, sehingga perubahan langsung berlaku pada stream yang sudah terbuka.
- **rollback snapshot**: rollback tidak lagi mengembalikan `users` lama atau private key TLS lama. Hanya bagian itu yang dipertahankan dari config saat ini; sisanya dari snapshot. Dengan YAML node, sehingga bagian lain tetap persis seperti snapshot. Tes `TestMergeCredentials_keepsCurrentUsersAndKey`.

#### M7 — perbandingan periode statistik dan config

- **perubahan**: `internal/stats/compare.go`: `GET /control/stats/compare?recent=`. Membandingkan window terbaru dengan window sebelumnya yang sama panjangnya (memakai `loadUnits(2W)`). Keluaran: jumlah query, diblokir, rasio blokir, rata-rata waktu proses, top diblokir, dan delta termasuk domain yang baru atau hilang dari daftar teratas.
- **perubahan**: `GET /control/snapshots/diff?from=&to=` (`to` bisa `current`). Memakai ulang analisis dampak M6.
- **tes**: `TestBuildCompare`, `TestBuildCompare_emptyWindows`, `TestFlattenTop_sumsAndOrders`.
- **batasan**: perbandingan hanya meliputi window yang ada di database statistik. Window sebelum statistik dimulai dihitung nol.

#### M8 — deteksi anomali

- **perubahan**: `internal/stats/anomaly.go`: `GET /control/anomalies?recent=`. Dua sumber: domain yang baru masuk daftar paling diblokir (dari M7), dan nama yang terlihat dibuat mesin (skor DGA-like berdasarkan entropi karakter dan proporsi digit, dihitung untuk setiap label selain TLD).
- **keputusan**: tidak ada blokir otomatis. Setiap kandidat punya `suggested_action` yang harus disetujui. UI memakai `applyRuleAction` dari M2 setelah klik manusia.
- **perbaikan**: label kedua dari belakang awalnya dipakai sebagai satu-satunya kandidat, sehingga nama acak di label paling kiri tidak terdeteksi. Sekarang semua label dinilai dan skor tertinggi dipakai. Ambang laporan 0,5.
- **tes**: `TestDGAScore`, `TestDGAScore_commonNamesStayBelowFlag`, `TestFindAnomalies`.
- **batasan**: ini heuristik. Tidak ada model. Nama CDN atau nama acak yang sah bisa tampil sebagai kandidat, dan itu sebabnya ada langkah persetujuan.

#### M9 — diagnostik resolver (IPv4, IPv6, DNSSEC, konektivitas)

- **perubahan**: `internal/dnsforward/resolverdiag.go`: `POST /control/diagnostics/resolver`. Empat cek terhadap satu upstream: IPv4 (`example.org` A), IPv6 (AAAA, tanpa data tetap sukses), DNSSEC valid (`sigok.verteiltesysteme.net`), dan validasi DNSSEC (`sigfail.verteiltesysteme.net` harus SERVFAIL; jika tidak, peringatan).
- **keputusan**: memakai gate `upstream_diagnostics` dan rate limit yang sama dengan M3.
- **tes**: `TestEvaluateCheck` (enam kasus termasuk kegagalan transport), `TestRunResolverChecks`.
- **batasan**: DNSSEC diuji dengan nama uji tetap. Jika resolver tidak mendukung DNSSEC, hasilnya peringatan, bukan kegagalan.

#### M10 — profil kebijakan

- **perubahan**: `internal/home/profiles.go`: profil `{name, filtering_enabled, filtering_schedule}` disimpan di `data/profiles.json` (izin `0600`, penulisan atomik). Endpoint: list, save (upsert), delete, dan preview.
- **keputusan**: preview memakai analisis dampak M6 pada salinan config. Tidak ada yang ditulis. **Penerapan ke klien tidak dilakukan oleh endpoint profil**, tetapi lewat endpoint update klien yang sudah ada. Ini sengaja: membangun ulang klien persisten dari profil berisiko, dan penerapan yang sudah ada sudah divalidasi.
- **tes**: `TestValidateProfileName`, `TestUpsertAndDeleteProfile`, `TestPreviewProfile` (termasuk klien yang tidak dikenal ditolak).

#### M14 — UI yang di-embed ke binary Go

- **perubahan**: target Makefile `embed-ui UI_DIST=...`: menghapus isi `build/` kecuali `gitkeep`, lalu menyalin dist UI ke `build/static/`. `main.go` meng-embed `build` dan server memakai subtree `build/static`. `login.html` dan `install.html` disalin dari `index.html` karena SPA sendiri menampilkan layar install dan sign-in.
- **temuan**: pertama kali UI diletakkan langsung di `build/`, server tidak menemukan apa pun (`fs.Sub` ke `build/static`). Diperbaiki.
- **verifikasi (binary sungguhan)**: `/` tanpa login redirect ke `/login.html` (judul "Sluice"). Aset JS 200. Setelah login, `/` 200 dengan judul "Sluice".
- **status**: `build/` diabaikan git, jadi build adalah artefak. Binary bisa dibuat tanpa Docker: `make embed-ui UI_DIST=...` lalu `go build`.

#### UI `adguard-next` untuk fitur baru

- **halaman baru**: Diagnostics (cek resolver dan pengukuran upstream 5 kali, riwayat), Insights (perbandingan periode, anomali dengan tombol Block lewat `applyRuleAction`, tombol Dismiss), Config (ekspor, daftar snapshot, perbandingan dengan sekarang, rollback dengan konfirmasi dua langkah dan catatan restart), Profiles (daftar, simpan, hapus, pratinjau).
- **verifikasi**: `pnpm typecheck` dan `pnpm build` lolos.
- **batasan**: UI untuk jadwal klien (M4) belum ada di form klien. Halaman Insights dan Config belum diuji di browser pada tahap ini.

#### Verifikasi keseluruhan

- `go vet ./...` lolos. `staticcheck ./internal/...` lolos (exit 0). `go test ./...` lolos: 33 `ok`, 0 `FAIL`.
- `golangci-lint` dipasang (v2.15.0) dan dijalankan: 12 temuan, semuanya di file yang tidak diubah pekerjaan ini (`aghnet`, `dhcpd`, `ipset`, `home/home.go`, `home/web.go`, `dnsforward_internal_test.go`). Tidak ada temuan baru dari pekerjaan ini. Kode lama tidak diubah.

#### Status

- M1–M10 dan M14 selesai dengan tes dan verifikasi. M7 dan M8 diuji unit; M7 diuji e2e lewat endpoint.
- Belum: UI jadwal klien (M4), pengujian browser untuk Insights dan Config, penerapan profil langsung dari halaman Profiles, dan perbaikan 12 temuan lint lama.

### M6 — analisis dampak sebelum config diterapkan (semua di `master`)

- **keputusan**: analisis adalah dry run. Endpoint `POST /control/config/impact` menerima config yang diusulkan dan membandingkannya dengan config yang sedang dipakai (dibaca dari file). Tidak ada yang ditulis. Penerapan tetap lewat jalur yang sudah ada.
- **keputusan**: perbandingan generik per field memakai nama tag YAML (`changedFields`). Daftar field yang berubah ikut berubah saat struct berubah, tanpa daftar field yang ditulis tangan.
- **keputusan**: jumlah domain yang terdampak **tidak** diestimasi, karena butuh unduhan daftar filter. Ini ditulis di respons (`note`), supaya tidak disangka lengkap.
- **keputusan**: `restart_required` bernilai true jika ada perubahan apa pun, karena sebagian besar pengaturan dibaca saat start.
- **perubahan**: `internal/home/impact.go` (baru): tipe hasil, parsing, perbandingan klien (per nama), filter (per URL), aturan kustom, DNS, dan mode (dinormalisasi, kosong sama dengan `standard`), serta handler dengan batas body 1 MB.
- **perubahan**: `internal/home/impact_internal_test.go` (baru): tes perubahan lengkap, konfigurasi identik, mode kosong, konfigurasi tanpa bagian `clients`, dan YAML/mode yang tidak valid.
- **perubahan**: `internal/featuremode/featuremode.go`: fitur `ConfigImpact` (mati di `safe`). `internal/home/control.go`: route didaftarkan sesuai mode. `openapi/openapi.yaml`: endpoint baru.
- **bug (diperbaiki, ditemukan tes)**: `persistentClients` tidak aman untuk nil. `clients` adalah pointer, jadi usulan tanpa bagian `clients:` membuat panic. Sekarang ditangani, dan ada tes.
- **perbaikan**: respons untuk usulan tidak valid mengirim `null` untuk daftar. Sekarang selalu array kosong (`emptyImpact`).
- **verifikasi (unit)**: semua tes impact lolos dengan `-race`.
- **verifikasi (end-to-end, binary sungguhan)**:
  - Usulan dengan klien baru, cache DNS berbeda, dan aturan kustom baru: respons menyebut `added: [impact-new]`, `dns: [cache_size]`, `user_rules: 0 → 1`, `restart_required: true`.
  - Dry run tidak menulis file (md5 sama sebelum dan sesudah) dan tidak menambah snapshot (7 tetap 7).
  - Usulan YAML rusak dan mode `turbo`: `valid: false` dengan pesan error jelas.
  - Mode `safe`: endpoint 404.
- **verifikasi (keseluruhan)**: `go vet ./...` lolos. `staticcheck` lolos (exit 0). `go test ./...` lolos: 33 `ok`, 0 `FAIL`.
- **batasan**: analisis dampak berbasis config, bukan efek pada lalu lintas nyata. Estimasi domain yang terdampak belum ada.
- **status**: M6 selesai, belum di-commit.

### M5 — ekspor config dan snapshot dengan rollback (semua di `master`)

- **keputusan**: snapshot dibuat setiap kali file konfigurasi berubah, sebelum ditimpa. Dibuat di semua mode, karena itu jaring pengaman. Endpoint ekspor dan rollback mengikuti mode (`config_snapshots`, mati di `safe`).
- **keputusan**: rollback **tidak** menerapkan perubahan langsung. Sebagian besar pengaturan dibaca saat start, jadi rollback menulis file, mencatat `restart_required: true`, dan perubahan berlaku setelah restart. Ini disengaja, supaya tidak ada keadaan setengah jalan.
- **perubahan**: `internal/home/snapshots.go` (baru): penyimpanan snapshot (`data/snapshots/<UTC>.yaml`, izin `0600`, 20 terakhir), daftar, pemangkasan, pembacaan dengan validasi id (mencegah path traversal), redaksi YAML (`password` dan `private_key` diganti `<redacted>`), dan tiga handler.
- **perubahan**: `internal/home/config.go`: `write()` memanggil `takeConfigSnapshot` sebelum menimpa. Kegagalan snapshot hanya dicatat dan tidak menghentikan penyimpanan konfigurasi.
- **perubahan**: `internal/home/control.go`: route snapshot didaftarkan hanya jika mode mengizinkan.
- **perubahan**: `internal/featuremode/featuremode.go`: fitur `ConfigSnapshots`.
- **perubahan**: `openapi/openapi.yaml`: tiga endpoint baru.
- **bug (diperbaiki)**: `saveSnapshot` dan `diagHistory.save()` memanggil `CloseReplace` dua kali (sekali manual, sekali oleh `WithDeferredCleanup`). Akibatnya muncul peringatan `file already closed` di log setiap kali menyimpan. Riwayat M3 sebenarnya tetap tersimpan, tapi error ini tidak tertangkap tes karena hanya tercatat sebagai peringatan. Sekarang `save()` mengembalikan `nil` dan finalisasi diserahkan ke `WithDeferredCleanup`. Tes regresi `save()` ditambahkan.
- **verifikasi (unit)**: `TestRedactConfigYAML`, `TestSnapshots_saveListPrune`, `TestReadSnapshot_rejectsBadIDs`, `TestTakeConfigSnapshot`, dan tes riwayat M3 lolos dengan `-race`.
- **verifikasi (end-to-end, binary sungguhan, mode `standard`)**:
  - Ekspor: `password: <redacted>`, tidak ada hash tersisa.
  - Perubahan `cache_size`: snapshot tercipta dengan nilai lama.
  - Rollback: `restart_required: true`, file kembali ke nilai lama, dan setelah restart nilai di server juga kembali.
  - Snapshot rusak: 400, file config tidak berubah (dibandingkan md5).
  - Id `../AdGuardHome`: 400.
- **verifikasi (mode `safe`)**: ekspor dan daftar snapshot 404. Perubahan config tetap membuat snapshot (5 menjadi 6).
- **verifikasi (keseluruhan)**: `go vet ./...` lolos. `staticcheck` lolos (exit 0) untuk paket yang disentuh. `go test ./...` lolos: 33 `ok`, 0 `FAIL`.
- **catatan**: karena snapshot dibuat setiap kali isi file berubah, start server pertama kali setelah migrasi konfigurasi juga bisa membuat snapshot. Itu wajar, dan terlihat di daftar.
- **status**: M5 selesai, belum di-commit.

### Batasan M3 dihapus, dan M4 selesai (semua di `master`)

- **izin**: penambahan dependensi dan modul diizinkan. Dipakai `golang.org/x/time/rate` (sudah ada di graph modul, sekarang direct di `go.mod`). Tidak ada dependensi lain yang ditambahkan.

#### Batasan M3 yang dihapus

- **bootstrap**: sebelumnya memakai resolver sistem untuk hostname DoH/DoT. Sekarang memakai `s.conf.BootstrapDNS` seperti jalur normal. Diuji: `https://dns.quad9.net/dns-query` menjawab 2/2 (median 28 ms).
- **riwayat tahan restart**: disimpan ke `data/upstream_diagnostics.json` (direktori query log) dengan `aghrenameio`, izin `0600`. Jalur diteruskan dari `initDNS` lewat `DNSCreateParams.DiagHistoryPath`. Diuji: 5 laporan tetap ada setelah restart. File yang rusak hanya dicatat sebagai peringatan dan riwayat dimulai kosong.
- **rate limit**: `rate.Limiter` dengan burst 5, satu token per 5 detik. Permintaan ke-6 dan seterusnya dijawab 429. Diuji: 4 pertama 200, lalu 429.
- **batas probe**: tetap 1–20 per permintaan. `attempts: 21` ditolak 400.

#### M4 — jadwal filtering per klien

- **keputusan**: jadwal memaksa filtering **menyala** untuk klien di rentang waktu tertentu, walaupun `filtering_enabled` mati. Di luar jadwal, pengaturan klien biasa berlaku. Jadwal kosong atau tidak ada berarti tidak ada efek. Ini memakai `schedule.Weekly` yang sudah ada.
- **keputusan**: gate mode `client_filtering_schedule` (aktif di `standard` dan `lab`). Di `safe`, jadwal tetap disimpan tetapi tidak diterapkan. Jadi mematikan mode tidak menghapus data jadwal.
- **perubahan**: `internal/client/persistent.go`: field `FilteringSchedule`, `ShallowClone`, dan helper `filteringEnabledAt` (nil-safe). `internal/client/storage.go`: `StorageConfig.FilteringScheduleEnabled`, dipakai di `ApplyClientFiltering`. `internal/home/clients.go`: field YAML `filtering_schedule` (opsional), konversi dua arah, dan gate dari mode. `internal/home/clientshttp.go`: field JSON `filtering_schedule`.
- **perubahan**: `internal/client/persistent_internal_test.go` (baru): lima kasus tabel untuk `filteringEnabledAt`.
- **verifikasi (end-to-end)**:
  - `standard`, klien dengan jadwal seminggu penuh dan filtering mati: `doubleclick` diblokir (`FilteredBlackList`).
  - Kontrol: jadwal kosong atau dihapus: `NotFilteredNotFound`.
  - `safe`, jadwal sama: `NotFilteredNotFound` (jadwal diabaikan). Endpoint diagnostik 404.

#### Kesalahan prosedur (dicatat supaya tidak terulang)

- Saat menguji mode, konfigurasi dikembalikan dari cadangan `AdGuardHome.yaml.bak` sebelum restart. Cadangan itu tidak berisi klien uji, sehingga klien hilang dan hasil uji pertama tidak valid. Ulang dengan urutan yang benar: klien dibuat di konfigurasi yang sedang berjalan.
- Setelah klien disimpan, AdGuard menulis blok `features:` sendiri ke YAML. Menambahkan blok kedua membuat YAML tidak bisa dibaca (`mapping key "features" already defined`). Helper uji sekarang menghapus blok lama sebelum menulis mode.
- Proses `AdGuardHome` lama dari sesi sebelumnya masih memegang port. Ditemukan dan dimatikan.
- Pola `pkill -f` dan `grep` ke nama proses ikut mencocokkan shell pemanggilnya (exit 144). Dipakai `pgrep -x` dan PID file.

#### Verifikasi keseluruhan

- `go vet ./...` lolos (seluruh repo).
- `go test ./...` lolos: 33 paket `ok`, 0 `FAIL`, exit 0.
- `staticcheck` terpasang (`2026.2.2`) dan dijalankan untuk paket yang disentuh M1–M4: exit 0, tanpa temuan. Ini mengganti batasan "lint tidak bisa dijalankan" sebagian. `golangci-lint` tetap belum dipasang.
- `gofmt -l` bersih.
- OpenAPI valid. Ditambahkan 429 untuk diagnostik dan `filtering_schedule` di schema `Client`.

#### Status

- M3 dan M4 selesai, belum di-commit.
- Sisa yang belum: `golangci-lint` (hanya `staticcheck`), dan UI `adguard-next` belum menampilkan jadwal maupun diagnostik upstream.

### Keputusan kerja: semua di `master`, tanpa branch

- **keputusan**: sesuai permintaan, semua progres dikerjakan langsung di `master` pada repo `Adguardhome`, tanpa branch dan tanpa pemecahan. Branch `feat/querylog-live-sse` dan `feat/upstream-diagnostics` sempat dibuat, belum punya commit, lalu dihapus. Perubahan M1 dan M3 sekarang ada bersama di working tree `master`, belum di-commit.

### M2 — perbaikan dari tinjauan keamanan otomatis

- **temuan (tinjauan keamanan)**: nama domain dari query log dimasukkan langsung ke sintaks aturan Adblock tanpa validasi. Karakter seperti `|`, `^`, `$`, atau spasi bisa mengubah makna aturan. Severity sedang.
- **perubahan**: `apps/web/src/pages/query-log/actions.ts`: `isValidHostname` (regex hostname, label 1–63 karakter, total ≤ 253). `applyRuleAction` menolak domain yang tidak valid. `QueryDetail.tsx`: tombol dinonaktifkan dan muncul pesan untuk domain yang tidak valid.
- **verifikasi**: regex diuji. Valid: `doubleclick.net`, `a.b-c.example`. Ditolak: `bad|rule`, `x^`, `sp ace`, `-lead.com`, `ok.com.`, label 64 karakter. Typecheck dan build `adguard-next` lolos.

### M3 — diagnostik upstream yang bisa diulang

- **temuan**: `POST /control/test_upstream_dns` hanya mengecek satu kali dan dipakai oleh validator konfigurasi. Tidak ada pengukuran berulang, tidak ada klasifikasi kegagalan, dan tidak ada riwayat.
- **perubahan**: `internal/dnsforward/upstreamdiag.go` (baru): `probeUpstream` (N probe ke satu upstream), `classifyDiagError` (kelas `timeout`, `refused`, `tls`, `other`), `percentile` (nearest-rank), `diagHistory` (ring terbatas 50 laporan, aman untuk konkurensi), handler `POST /control/diagnostics/upstream` dan `GET /control/diagnostics/upstream/history`.
- **perubahan**: `internal/dnsforward/upstreamdiag_internal_test.go` (baru): tes klasifikasi, persentil, hitungan probe, batal konteks, dan batas riwayat.
- **perubahan**: `internal/featuremode/featuremode.go`: fitur `UpstreamDiagnostics`, aktif di `standard` dan `lab`, mati di `safe`. `internal/dnsforward/config.go`: flag `UpstreamDiagnostics`. `internal/dnsforward/http.go`: route didaftarkan hanya jika flag aktif. `internal/dnsforward/dnsforward.go`: field `diagHistory`. `internal/home/dns.go`: flag dikirim dari mode.
- **perubahan**: `openapi/openapi.yaml`: dua path baru didokumentasikan.
- **bug (diperbaiki)**: saat konteks dibatalkan (klien menutup koneksi), probe yang belum dikirim dihitung sebagai kegagalan dengan kelas `other`. Itu salah, karena pembatalan bukan masalah upstream. Perbaikan: loop berhenti saat konteks selesai, `Attempts` hanya menghitung probe yang benar-benar dikirim, dan pembatalan tidak masuk `Failures`. Tes `TestProbeUpstream_cancelledContext` menangkap bug ini.
- **verifikasi (unit)**: `go vet` lolos untuk `dnsforward`, `featuremode`, `home`, `querylog`. Tes `dnsforward`, `home`, `querylog`, `featuremode`, `aghhttp` lolos. Tes M3 lolos dengan `-race`.
- **verifikasi (end-to-end, binary sungguhan)**:
  - Probe ke `9.9.9.9` dengan 3 percobaan: 3 terjawab, median 26,8 ms, p95 37,2 ms, tanpa kegagalan.
  - Probe ke `127.0.0.1:9` dengan 2 percobaan: `failures: {refused: 2}`.
  - `attempts: 0` ditolak dengan 400.
  - Riwayat berisi kedua laporan.
  - Mode `safe`: endpoint diagnostik 404, tetapi `test_upstream_dns` yang lama tetap 200.
- **batasan**: riwayat hanya di memori dan hilang saat restart. Upstream dengan hostname (misalnya DoH) memakai resolver sistem karena tidak ada bootstrap di jalur diagnostik. Ini akan dibahas sebelum dipakai untuk upstream yang butuh bootstrap khusus.
- **status**: M3 selesai untuk kriteria roadmap, belum di-commit.

### M2 — "Kenapa diblokir?" dan aksi satu klik di UI `adguard-next`

- **keputusan**: target UI adalah `adguard-next` (sesuai roadmap). Tidak ada perubahan Go. Referensi UI: `client_v2/.../DetailModal` dan `ActionFooter`.
- **temuan**: `QueryLogItem.rules[].text` dan `filter_list_id` sudah tersedia. `POST /control/filtering/set_rules` menggantikan seluruh daftar aturan, jadi aksi harus mengambil daftar lama dulu.
- **perubahan**: `packages/api-client/src/types.ts`: tipe `ResultRule`, field `rules` di `QueryLogItem`. `endpoints.ts`: `filteringSetRules`.
- **perubahan**: `apps/web/src/pages/query-log/model.ts`: field `reason` dan `rules` di baris, `REASON_LABELS`, `firstRuleText`.
- **perubahan**: `apps/web/src/pages/query-log/actions.ts` (baru): `applyRuleAction` menambah `||domain^` atau `@@||domain^`, dan menghapus aturan lawannya dulu agar tidak pernah bertentangan.
- **perubahan**: `components/QueryDetail.tsx` dan `.css` (baru): panel detail dengan alasan, aturan yang cocok, dan tombol "Block domain" serta "Allow domain".
- **perubahan**: `components/QueryRow.tsx`: baris bisa diklik atau dipilih dengan Enter. `QueryLogPage.tsx`: panel muncul di atas tabel, dan ada notifikasi hasil aksi.
- **verifikasi (build)**: `pnpm typecheck` dan `pnpm build` lolos untuk `adguard-next`.
- **verifikasi (browser, backend sungguhan)**:
  - Klik baris yang diblokir menampilkan "Blocked by a filter rule" dan aturan `||doubleclick.net^`.
  - "Allow domain" menyimpan `@@||m2-blocked.doubleclick.net^` di server, dengan pesan konfirmasi.
  - "Block domain" menghapus aturan allow dan menyimpan `||m2-blocked.doubleclick.net^`. Arah sebaliknya juga benar.
  - Aturan uji dibersihkan setelahnya (`user_rules: []`).
- **limitasi**: "Disable filter list" dari `client_v2` belum dipindah, karena di luar kriteria M2. Panel belum memakai stream M1. Keduanya masuk backlog.
- **status**: M2 selesai untuk kriteria yang ditetapkan roadmap. Belum di-commit.

### Sistem mode dan risiko ringan

- **jawaban (status)**: frontend **belum** diperbarui. `client_v2` belum di-generate ulang, dan UI `adguard-next` belum memakai stream. Backend M1 sudah ada di branch.
- **keputusan**: sistem mode dengan tiga nilai (`safe`, `standard`, `lab`) di blok `features:` pada YAML. Default `standard`. Nilai salah menolak startup.
- **perubahan**: `internal/featuremode/featuremode.go` (baru): `Mode`, `Feature`, `Parse`, `Enabled`. Fitur tak dikenal selalu mati.
- **perubahan**: `internal/featuremode/featuremode_test.go` (baru): tes parsing dan gate.
- **perubahan**: `internal/home/config.go`: field `Features featuresConfig`, metode `mode()`, validasi di `parseConfig`.
- **perubahan**: `internal/home/dns.go`: `LiveStream` dikirim ke query log dari mode.
- **perubahan**: `internal/querylog/querylog.go`: field `LiveStream` di `Config`. `http.go`: route stream hanya didaftarkan jika aktif.
- **perubahan**: `internal/querylog/live_internal_test.go`: tes gate route (`TestQueryLog_initWeb_liveStreamGate`).
- **verifikasi (unit)**: `go vet` lolos untuk `querylog`, `featuremode`, `home`. `go test -race` lolos untuk `querylog` dan `featuremode`. `go test` lolos untuk `home` dan `aghhttp`.
- **verifikasi (end-to-end, binary dengan 4 kondisi)**:
  - `safe`: login 200, stream 404.
  - `standard`: login 200, stream 200.
  - `lab`: login 200, stream 200.
  - tanpa blok `features` (default): login 200, stream 200.
  - `turbo`: startup gagal dengan pesan `features: unknown feature mode "turbo"`.
- **masalah (diperbaiki)**: gofmt menandai urutan import di `live_internal_test.go`. Diperbaiki dengan `gofmt -w`.
- **temuan (review diff)**: pada `config.go`, komentar `parseConfig` tergeser ke atas `featuresConfig`. Diperbaiki, dan komentar kembali ke fungsinya. Impor `featuremode` awalnya masuk ke grup standard library di `config.go` dan `dns.go`. Dipindah ke grup paket internal sesuai konvensi. Nama return `m` di `mode()` dihapus.
- **verifikasi (ulang setelah rapi-rapi)**: `go test -race` untuk `querylog` dan `featuremode` lolos. `go test` untuk `home` dan `aghhttp` lolos. End-to-end `safe` (stream 404) dan `standard` (stream 200) lolos lagi.
- **dokumen**: [03-risk-register.md](03-risk-register.md) (16 risiko, status tiap risiko) dan [04-operating-modes.md](04-operating-modes.md) (cara pakai dan cara menambah fitur).
- **status**: masih belum di-commit. Risiko terbuka sebelum merge: lint penuh (R11) dan tes seluruh repo (R12).

### M1 — progres implementasi (di bawah temuan di atas)

- **perubahan**: `internal/querylog/live.go` (baru): subscriber dengan channel berbuffer 256, fan-out non-blokir `notify`, handler `handleQueryLogStream` (SSE: event `entry`, `dropped`, heartbeat komentar), dan `isEnabled`.
- **perubahan**: `internal/querylog/qlog.go`: field `subsMu`, `subs`, `subsLen` (atomic), `stopLive`, `stopOnce`; `Add` memanggil `l.notify(entry)` setelah `Push`; `Shutdown` menutup `stopLive` lebih dulu agar stream tidak menggantung.
- **perubahan**: `internal/querylog/querylog.go`: inisialisasi `subs` dan `stopLive` di `newQueryLog`.
- **perubahan**: `internal/querylog/http.go`: route `GET /control/querylog/stream` didaftarkan di `initWeb`.
- **perubahan**: `internal/querylog/live_internal_test.go` (baru): tes fan-out, drop saat penuh, unsubscribe, tanpa subscriber, endpoint stream, endpoint saat nonaktif (409), shutdown menutup stream, dan benchmark `Add`.
- **masalah (diperbaiki)**: `gofmt`/`vet` lolos, tetapi tes stream gagal dengan `-race` karena `httptest.ResponseRecorder` dibaca saat handler masih menulis. Diganti `syncWriter` yang dikunci mutex di tes. Kode produksi tidak berubah.
- **verifikasi**: `go vet ./internal/querylog/` lolos. `go test -race -count=1 ./internal/querylog/` lolos. Tes fokus stream lolos `-race -count=3`.
- **verifikasi (benchmark, 3 run, 300k iterasi, konfigurasi identik)**:
  - `master` (baseline): ~1,2 µs/op, 1040 B/op, 12 allocs/op.
  - branch tanpa subscriber: ~1,2 µs/op, 1040 B/op, 12 allocs/op. Tidak ada regresi.
  - branch dengan 1 subscriber: ~1,5 µs/op, 1040 B/op, 12 allocs/op. Naik ~0,25 µs karena kirim channel dan drain.
  - Angka mentah: `/mnt/second-brain-projects/sluice/.agh/bench-base.txt` dan `bench-live.txt`.
- **limitasi**: benchmark dengan subscriber menjalankan goroutine drain yang tidak berhenti sampai proses selesai. Ini hanya di benchmark, bukan di kode produksi.
- **temuan (review diff)**: route `/control/querylog/stream` awalnya ditempatkan di bawah komentar `// Deprecated handlers.` di `http.go`. Sudah dipindah ke blok route biasa.
- **verifikasi (end-to-end, binary dari branch)**: `GET /control/querylog/stream` tanpa login mengembalikan 401. Setelah login: `200`, `Content-Type: text/event-stream`, `X-Accel-Buffering: no`. Dua query DNS menghasilkan dua event `entry` dengan JSON yang sama bentuknya dengan item `/control/querylog`. DNS tetap menjawab selama stream aktif.
- **verifikasi (regresi)**: `go build ./...` lolos. `go vet ./internal/querylog/ ./internal/home/` lolos. `go test -race ./internal/querylog/` lolos. `go test ./internal/aghhttp/ ./internal/home/` lolos.
- **temuan**: tiga literal `queryLog{}` di `decode_internal_test.go` tidak menginisialisasi `subs` dan `stopLive`. Aman karena tes itu tidak memanggil stream atau `Shutdown`. Dicatat sebagai hal yang harus diingat jika ada konstruktor baru.
- **status**: perubahan belum di-commit (branch `feat/querylog-live-sse`). `git diff --stat`: 4 file berubah, 2 file baru (`live.go`, `live_internal_test.go`).
- **limitasi**: klien `client_v2` belum di-generate ulang dari spesifikasi (`orval`), dan UI belum memakai stream. Itu langkah berikutnya.

### M1 — live query log (SSE), branch `feat/querylog-live-sse`

- **keputusan**: pekerjaan dilakukan di branch baru `feat/querylog-live-sse` pada repo `Adguardhome` (dari `master`). Tidak ada commit sampai diminta.
- **temuan**: titik tulis query log adalah `(*queryLog).Add` di `internal/querylog/qlog.go`. Entri masuk lewat `l.buffer.Push(entry)` di bawah `l.bufferLock`.
- **temuan**: komentar struct menyatakan bahwa entri di buffer **tidak boleh diubah**, sehingga entri aman dibagikan ke subscriber tanpa disalin.
- **temuan**: konversi JSON ada di `internal/querylog/json.go` (`entryToJSON(ctx, entry, anonFunc)`). Bisa dipanggil dari goroutine stream, bukan di jalur `Add`.
- **temuan**: pola handler mengikuti `handleQueryLog` di `internal/querylog/http.go`: `aghhttp.ErrorAndLog` untuk error, `aghhttp.WriteJSONResponseOK` untuk sukses, dan `l.anonymizer.Load()` untuk fungsi anonimisasi.
- **temuan**: registrasi route ada di `initWeb()` (`http.go`) lewat `l.conf.HTTPReg.Register(method, path, handler)`.
- **temuan**: server HTTP memakai `WriteTimeout` (`internal/home/home.go`, `web.go`). Stream SSE akan terputus kecuali deadline tulis per-request dihapus. Writer tidak dibungkus middleware, jadi `http.NewResponseController(w)` bisa dipakai.
- **temuan**: `Shutdown` di `qlog.go` memanggil `flushLogBuffer` jika file aktif. Handler stream yang masih hidup perlu diberi sinyal berhenti, supaya shutdown tidak menggantung.
- **temuan**: konstruktor `newQueryLog` di `querylog.go` membuat struct `queryLog` secara langsung, jadi field baru (subscriber, sinyal berhenti) harus diinisialisasi di sana.
- **temuan**: helper tes yang ada: `newTestQueryLog(tb)` di `http_internal_test.go`, `addTestEntry(l, host, answer, client, reason)` di `querylog_internal_test.go`, dan `testLogger`, `testTimeout`, `testClientIPv4`, `testAnswerIPv4`.
- **keputusan**: subscriber memakai channel berbuffer. Jika penuh, entri dibuang dan dihitung, bukan menunggu. Ini menjaga `Add` tetap non-blokir.
- **keputusan**: fast path `atomic` untuk jumlah subscriber, supaya `Add` tanpa subscriber hampir tanpa biaya.
- **keputusan**: endpoint `GET /control/querylog/stream`, `text/event-stream`, event `entry`, `dropped`, dan heartbeat komentar.

### Audit integrasi uBlock Origin dengan Sluice (2026-10-23)

- **keputusan**: audit dicatat di [07-ublock-integration-audit.md](07-ublock-integration-audit.md). Tidak ada kode integrasi dibuat.
- **temuan**: cookie sesi Sluice `agh_session` memakai `SameSite=Lax` (`internal/home/authhttp.go:236–241`), jadi ekstensi tidak bisa memakainya. Jalur yang realistis adalah Basic auth (`internal/home/authhttp.go:557`).
- **temuan**: CORS di `internal/home/control.go:423–434` hanya mengizinkan origin HTTP untuk host yang sama. Ekstensi butuh `host_permissions` untuk `127.0.0.1`.
- **temuan**: `POST /control/filtering/set_rules` mengganti seluruh `UserRules` (`internal/filtering/http.go:344–362`). Integrasi harus read-modify-write.
- **temuan**: uBlock Origin tidak mengirim telemetri ke host tetap. Satu-satunya jaringan keluar adalah unduhan daftar filter (`src/js/assets.js:243`).
- **temuan**: uBO MV2 (`platform/chromium/manifest.json`) memakai `webRequestBlocking` dan `<all_urls>`. Kompromi uBO juga berarti kompromi kredensial Sluice bila disimpan di ekstensi.
- **keputusan**: arah pertama adalah uBO → Sluice (tambah `||domain^` ke aturan kustom). Arah sebaliknya dan penyajian daftar dari Sluice ditunda.
- **blocker**: kredensial admin tidak boleh disimpan di ekstensi. Sluice perlu token dengan cakupan terbatas dulu. Dicatat sebagai R1.
- **limitasi**: belum ada pengujian di browser. Basic auth, CORS, dan semantik `set_rules` masih perlu diverifikasi.

### Lengkapi halaman setting di adguard-next (2026-10-23)

- **perubahan**: DoH aktif lewat HTTPS di 127.0.0.1:443. CA dan sertifikat lokal di ~/.local/share/sluice/tls/, CA dipasang ke ~/.pki/nssdb. Konfigurasi tls diaktifkan dengan DoT dan DoQ dimatikan. Backup: AdGuardHome.yaml.bak-doh-*.
- **verifikasi**: GET https://127.0.0.1/dns-query mengembalikan 200 application/dns-message.
- **perubahan (klien API)**: packages/api-client/src/types.ts dan endpoints.ts menambah TLS, rewrite, blocked services, safe search, safe browsing, parental, dan DHCP (status).
- **perubahan (UI)**: halaman baru Encryption (pages/encryption), Blocked services (pages/blocked), dan DHCP read-only (pages/dhcp). DnsRewritesCard diganti dari placeholder menjadi daftar, tambah, hapus, dan aktif/nonaktif. Kartu Protection di Settings untuk safe search, safe browsing, dan parental.
- **keputusan**: DHCP hanya baca. Mengubah rentang alamat bisa memutus jaringan, jadi tidak dibuat di tahap ini.
- **keputusan**: sertifikat dibaca dari file di server (path), bukan PEM di browser, supaya private key tidak lewat browser.
- **verifikasi (typecheck dan build)**: pnpm -r typecheck dan pnpm -r build lolos.
- **verifikasi (endpoint)**: sembilan endpoint baru di server menjawab 401 tanpa login, artinya terdaftar.
- **limitasi**: UI belum diuji di browser karena butuh login dengan akun admin. Tombol-tombol itu belum dijalankan.
- **limitasi**: ide di luar daftar setting (pause per klien, profil cepat, rewrite nama lokal, peringatan perangkat baru) belum dikerjakan.

### DoT, DoQ, IPv6, upstream berbasis IP, dan dashboard top-10 (2026-10-23)

- **perubahan (config)**: tls.port_dns_over_tls dan port_dns_over_quic = 853. dns.bind_hosts menambah ::1. Backup: AdGuardHome.yaml.bak-dot-164737.
- **perubahan (config)**: upstream Quad9 pindah dari hostname ke IP (https://9.9.9.10/dns-query). Menutup titik lemah lookup dns10.quad9.net lewat bootstrap biasa. Backup: AdGuardHome.yaml.bak-ipupstream-*.
- **verifikasi**: https://9.9.9.10/dns-query menjawab 200 dengan sertifikat tervalidasi. Hostname dns10.quad9.net dengan --resolve ke IP juga 200.
- **limitasi**: DNSCrypt belum diuji. dnscrypt-proxy tidak terpasang, dan memasangnya butuh sudo dan persetujuan.
- **limitasi**: VPN (WireGuard) belum diuji. wg tidak terpasang, dan konfigurasi interface butuh root.
- **perubahan (UI)**: dashboard menampilkan 10 baris teratas per daftar, dengan tombol See all ke halaman #/top. Halaman top punya pencarian, paginasi 25 per halaman, dan tombol kembali.
- **perubahan (UI)**: baris daftar masuk bertahap (stagger), memakai token --motion-base dan --motion-ease, dan dimatikan jika prefers-reduced-motion.
- **perubahan (UI)**: ikon di tombol See all: block, travel_explore, devices.
- **verifikasi (build)**: pnpm -r typecheck dan build lolos. Binary dibangun dan dipasang, sha256 cocok.
- **limitasi**: sidebar dan header level berikutnya, serta ide tambahan, belum dikerjakan.

### DNSCrypt sebagai upstream, tanpa root (2026-10-23)

- **perubahan**: dnscrypt-proxy 2.0.45 diunduh dari archive.ubuntu.com (bukan ESM, karena ESM 401) dan diekstrak ke ~/.local/share/sluice/dnscrypt/root. Tidak ada paket sistem yang terpasang dan tidak ada service systemd.
- **verifikasi**: dnscrypt-proxy sebagai klien DNSCrypt ke quad9-dnscrypt-ip4-nofilter-pri menjawab example.com dengan NOERROR dan flag ad (DNSSEC tervalidasi).
- **perubahan (config)**: stamp sdns:// Quad9 DNSCrypt ditambahkan ke dns.upstream_dns Sluice, di samping DoH 9.9.9.10. Backup: AdGuardHome.yaml.bak-dnscrypt-*.
- **limitasi**: upstream DNSCrypt Sluice belum diuji lewat Sluice sendiri, baru lewat klien dnscrypt-proxy. Itu butuh restart dan query lewat Sluice.
- **limitasi**: Sluice belum menjadi server DNSCrypt untuk klien. Listener DNSCrypt sisi server belum dikonfigurasi.
- **limitasi**: VPN belum dikerjakan.

### Listener DNSCrypt sisi server dan navigasi per topik (2026-10-23)

- **perubahan (config)**: tls.port_dnscrypt = 5443, tls.dnscrypt_config_file = ~/.local/share/sluice/dnscrypt/server.yaml. File dibuat dengan GenerateResolverConfig dari pustaka AdGuardTeam/dnscrypt, provider sluice.local, sertifikat 90 hari, izin 0600. Backup: AdGuardHome.yaml.bak-dnscrypt-srv-*.
- **perubahan**: stamp klien untuk Sluice disimpan di ~/.local/share/sluice/dnscrypt/stamp.txt.
- **perubahan (UI)**: navigasi dikelompokkan menjadi 4 topik: Overview, Protection, Network, System. Judul topik muncul di drawer. Bottom bar dan rail tidak berubah.
- **verifikasi**: pnpm -r typecheck dan build lolos. Binary dibangun ulang dan dipasang, sha256 d032fd6b79568727.
- **limitasi**: listener DNSCrypt belum diuji karena service belum direstart. Pengujian dengan klien dnscrypt-proxy menunggu restart.
- **limitasi**: folder ~/.local/share/sluice/dnscrypt/root berisi dnscrypt-proxy yang sudah tidak dipakai. Boleh dihapus.

### Cek kebocoran IPv6 dan penguncian DNS (2026-10-23)

- **temuan**: ipv6.ignore-auto-dns = no pada koneksi "Wired connection 5". Server DNS IPv6 dari router (RDNSS) akan dipakai dan bisa melewati Sluice. Saat ini PC belum punya alamat IPv6 global, jadi belum ada kebocoran aktif.
- **perubahan**: nmcli connection modify "Wired connection 5" ipv6.ignore-auto-dns yes ipv6.dns ::1. Tidak perlu sudo. Diterapkan dengan nmcli device reapply.
- **verifikasi**: /etc/resolv.conf berisi nameserver 127.0.0.1 dan ::1. Sluice menjawab lewat ::1 (example.com NOERROR, doubleclick.net 0.0.0.0).
- **temuan**: tes whoami.akamai sebelumnya memakai server Akamai langsung, jadi tidak valid sebagai tes kebocoran. Belum dibuktikan IP resolver mana yang terlihat dari internet.
- **keputusan**: WARP dan VPN belum dipasang. Dicatat sebagai opsi yang menggeser kepercayaan dari ISP ke penyedia, bukan penghapusan kepercayaan.

### Skrip setup Sluice + DNSCrypt + WireGuard (2026-10-23)

- **perubahan**: docs/tools/sluice-setup.sh dengan perintah keys, wg-conf, check, doctor. Skrip tidak menjalankan perintah root dan hanya mencetak perintah sudo yang harus dijalankan pengguna.
- **perubahan**: kunci WireGuard lokal dibuat di ~/.local/share/sluice/wireguard/ (private.key 0600, public.key). Kunci privat tidak pernah ditampilkan.
- **verifikasi**: doctor menunjukkan service aktif, autostart aktif, listener 53/::1/443/853/5443 terlihat, example.com dijawab, doubleclick.net 0.0.0.0. Perintah wg-conf diuji dengan endpoint sementara, lalu file uji dihapus.
- **limitasi**: wireguard-tools belum terpasang. Butuh sudo apt install wireguard-tools (dijalankan pengguna).
- **limitasi**: tunnel belum aktif. Belum ada server. Full tunnel bisa memutus akses SSH kalau salah, jadi tidak dijalankan otomatis.
- **limitasi**: Address 10.66.66.2/32 masih nilai awal. Harus cocok dengan konfigurasi di server saat VPS sudah ada.

### Status komponen dan real-time (2026-10-23)

- **status**: DNS (Sluice), DNSCrypt (listener dan upstream), dan wireguard-tools sudah terpasang. wg0.conf belum dibuat (menunggu VPS).
- **status**: ide di 08-setup-from-scratch.md bagian 15 belum dikerjakan.
- **perubahan**: app/poll.ts berisi createPolledResource, yang mengambil ulang data tiap N ms dan berhenti saat tab tidak terlihat atau komponen dilepas.
- **perubahan**: Dashboard dari 15 detik menjadi 5 detik. Status Protection di Settings (safe search, safe browsing, parental) 5 detik. DHCP 5 detik. Blocked services 10 detik.
- **limitasi**: Encryption tidak diubah. Form-nya akan tertimpa saat data diambil ulang.
- **limitasi**: Query log sudah real-time lewat SSE. Halaman lain masih polling, bukan push.
- **verifikasi**: pnpm -r typecheck dan build lolos. Binary dibangun ulang dan dipasang (sha256 8b4771a1cdf6639c).

### WARP tunnel-only sebagai jalur keluar (2026-10-23)

- **keputusan**: pakai WARP (klien resmi, sudah terpasang sebelumnya). Tidak memakai WireGuard ke VPS untuk sementara, karena WARP menempati rute default.
- **perubahan**: warp-cli mode tunnel_only, lalu warp-cli connect. Mode tunnel_only membuat tunnel tanpa mengambil alih DNS, jadi DNS tetap ke Sluice.
- **verifikasi**: cdn-cgi/trace menunjukkan warp=on (colo SIN). example.com dijawab, doubleclick.net 0.0.0.0, resolv.conf tetap 127.0.0.1 dan ::1, DoH 9.9.9.10 menjawab 200 lewat tunnel.
- **limitasi**: usque belum diunduh, menunggu persetujuan. Upstream yang dimaksud di chat belum dijelaskan.

### usque dipasang (2026-10-23)

- **perubahan**: usque v4.2.1 linux amd64 diunduh dari GitHub releases. SHA-256 cocok dengan checksums.txt (4117e206...).
- **lokasi**: ~/.local/share/sluice/usque/bin/usque, dengan LICENSE.md (MIT) dan README.md.
- **verifikasi**: usque --help berjalan.
- **limitasi**: belum ada registrasi dan belum ada tunnel dari usque. Registrasi usque membuat akun WARP baru yang terpisah dari warp-cli. Belum dijalankan karena belum diminta.

### WARP sebagai jalur utama, auto-config per versi, dan auto-start (2026-10-23)

- **keputusan**: WARP menjadi jalur utama keluar. WireGuard turun jadi cadangan, tidak aktif bersamaan dengan WARP.
- **perubahan**: tools/sluice-setup.sh mendapat warp-up, warp-down, warp-status, dan warp-unit. Versi dibaca dari warp-cli --version, mode dipilih dari warp-cli mode --help (tunnel_only lalu warp).
- **perubahan**: warp-up memverifikasi warp=on lewat cdn-cgi/trace. Kalau gagal, WARP dimatikan lagi dan DNS Sluice tidak diubah.
- **perubahan**: warp-unit menulis drop-in ke ~/.local/share/sluice/systemd/warp.conf. ExecStartPost menjalankan warp-up 5 detik setelah start, dan ExecStop menjalankan warp-down.
- **verifikasi**: warp-up dijalankan ulang saat sudah terhubung, hasilnya exit 0 dan warp=on. DNS example.com tetap dijawab Sluice.
- **limitasi**: drop-in belum dipasang ke /etc. Pemasangan butuh sudo dan dijalankan pengguna.
- **limitasi**: kontrol WARP dari UI Sluice belum ada. Itu butuh endpoint backend baru dan perlu keputusan keamanan.
- **dokumen**: 08-setup-from-scratch.md bagian 10 dan tabel status diperbarui.

### Cek jaringan lokal dengan WARP dan private_networks (2026-10-23)

- **verifikasi**: gateway LAN 10.143.80.37 terjangkau dengan WARP aktif (0% loss). WARP memakai policy routing (fwmark 0x100cf), jadi tabel routing LAN tidak berubah.
- **temuan**: bridge virbr0 (192.168.100.0/24 dan 192.168.1.0/24) berstatus linkdown karena VM ImmortalWRT mati.
- **temuan**: router 10.143.80.37 menjawab DNS publik, tapi tidak punya PTR untuk alamat LAN.
- **perubahan (config)**: dns.private_networks diisi RFC1918 dan loopback (10/8, 172.16/12, 192.168/16, 127/8, ::1, fc00::/7). Query PTR untuk alamat privat tidak lagi dikirim ke upstream publik. Backup: AdGuardHome.yaml.bak-private-net-*.
- **perubahan**: sluice-setup.sh check menampilkan status WARP dan reachability gateway LAN.
- **limitasi**: perubahan private_networks butuh restart service. Belum diuji setelah restart.

### UI WARP dan tes kebocoran (2026-10-23)

- **perubahan (backend)**: internal/home/warphttp.go menambah GET /control/warp/status, POST /control/warp/connect, dan POST /control/warp/disconnect. Argumen warp-cli tetap di kode, tidak dari request. Connect memakai tunnel_only lalu fallback ke warp.
- **perubahan (UI)**: kartu WARP di Settings, dengan status dan tombol connect atau disconnect. Status diambil ulang tiap 5 detik.
- **perubahan (skrip)**: sluice-setup.sh leak-test menjalankan tes kebocoran: resolver sistem, DNS langsung ke 8.8.8.8, koneksi DNS keluar, dan warp=on.
- **verifikasi**: go vet dan gofmt lolos untuk internal/home. Typecheck dan build UI lolos. Binary dibangun dan dipasang (sha256 691aded4a561db37).
- **temuan**: leak-test menemukan bocor. Query langsung ke 8.8.8.8 dijawab (104.20.23.154). Aturan nft belum berhasil karena butuh dnat ip dan kemungkinan route_localnet.
- **limitasi**: UI WARP belum diuji di browser. Perlu restart dan login.

### Monitor trafik WARP dan interface (2026-10-23)

- **perubahan (backend)**: internal/home/trafficstats.go. Sampler membaca counter byte /sys/class/net/CloudflareWARP dan interface default (dari /proc/net/route) tiap 5 detik, dan `warp-cli tunnel stats` tiap 30 detik. Riwayat disimpan di memori: 720 sampel bytes (1 jam) dan 120 sampel WARP (1 jam). Endpoint GET /control/traffic.
- **perubahan (UI)**: halaman Traffic di grup Overview. Kecepatan download dan upload per detik, total sejak start, info tunnel WARP (latensi, loss, protokol, colo, handshake), grafik riwayat satu jam, dan riwayat latensi WARP.
- **verifikasi**: go vet dan gofmt lolos. Typecheck dan build UI lolos. Binary dibangun dan dipasang (sha256 cc54ce5ebd265b74).
- **limitasi**: riwayat hilang saat restart, sesuai desain. Counter interface fisik juga mencakup trafik LAN.
- **limitasi**: belum diuji di browser. Perlu restart dan login.

### Riwayat tersimpan dan peringatan WARP (2026-10-23)

- **perubahan (backend)**: riwayat trafik disimpan ke <workDir>/traffic-history.json setiap menit, lewat file sementara lalu rename. Riwayat dimuat saat start. File rusak atau hilang tidak menghentikan sampler.
- **perubahan (backend)**: peringatan di GET /control/traffic. WARP tidak aktif, interface fisik tidak terbaca, latensi di atas 250 ms, dan loss di atas 2%.
- **perubahan (UI)**: peringatan tampil sebagai banner di halaman Traffic.
- **verifikasi**: go vet dan gofmt lolos. Typecheck dan build UI lolos. Binary dipasang (sha256 a0420bdc5ae9be9e).
- **status ide**: 1 (riwayat tersimpan) dan 2 (peringatan) selesai. 3 sampai 6 belum: pemisahan trafik LAN, statistik per perangkat, jeda WARP berjangka, dan speed test.
- **temuan**: tes kebocoran masih BOCOR ke 8.8.8.8, karena aturan nft belum dijalankan.

### Jeda WARP berjangka (2026-10-23)

- **perubahan (backend)**: POST /control/warp/pause dengan body {"minutes": 1..240}. WARP diputus, lalu disambung lagi lewat time.AfterFunc di server. Status GET /control/warp/status berisi paused_until. Connect dan disconnect manual membatalkan jeda.
- **perubahan (UI)**: kartu WARP di Settings punya tombol 30 menit dan 1 jam, serta keterangan sampai jam berapa.
- **limitasi**: jeda ada di memori. Restart Sluice mengakhiri jeda, dan drop-in menyalakan WARP lagi.
- **verifikasi**: go vet dan gofmt lolos. Typecheck dan build UI lolos. Binary dipasang (sha256 d2ac0aacac211039).
- **status ide**: 5 selesai. 3, 4, dan 6 belum.

### Speed test berkala dengan opsi on dan off (2026-10-23)

- **perubahan (backend)**: internal/home/speedtest.go. Default off. Interval yang diizinkan 30, 60, 360, atau 1440 menit. Tes mengunduh 10 MB dan mengunggah 2 MB ke speed.cloudflare.com. Hasil disimpan di workDir/speedtest.json, 100 hasil terakhir. Endpoint GET /control/speedtest, PUT /control/speedtest/config, dan POST /control/speedtest/run (satu tes bersamaan saja).
- **perubahan (UI)**: kartu Speed test di halaman Traffic, dengan saklar on/off, pilihan interval, tombol Run now, dan 8 hasil terakhir.
- **verifikasi**: go vet dan gofmt lolos. Typecheck UI lolos. Build UI dan binary dipasang.
- **limitasi**: belum diuji langsung. Tes mengonsumsi data, jadi belum dijalankan.

### Tahap 1 — pencatatan aktivitas: penyimpanan, grup layanan, retensi 30 hari (2026-10-23)

- **keputusan**: pencatatan hanya mungkin dari sisi DNS (domain, jenis query, klien, diblokir atau tidak, alasan). Header HTTP, tipe konten, dan ukuran per situs TIDAK bisa dilihat dari server DNS, karena itu ada di dalam koneksi HTTPS terenkripsi. Ini beda dengan AdGuard Android, yang memakai VPN lokal di perangkat.
- **perubahan (querylog)**: internal/querylog/live.go menambah tipe ekspor Entry dan mekanisme subscriber kedua (extSubs), paralel dengan SSE yang sudah ada. internal/querylog/qlog.go memanggil notifyExt(entry) setelah notify(entry) di Add(). internal/querylog/querylog.go menambah Subscribe() ke interface QueryLog.
- **perubahan (filtering)**: internal/filtering/servicedomains.go (baru), fungsi ekspor ServiceDomains() yang mem-parse field Rules dari katalog blocked services (servicelist.go) menjadi pasangan domain ke nama layanan dan grup. Dipakai untuk mengelompokkan SEMUA query (bukan cuma yang diblokir) ke layanan yang dikenal.
- **perubahan (home)**: internal/home/activitystore.go (baru). Database bbolt activity.db di workDir, bucket "entries" dengan kunci terurut waktu (8 byte waktu + 8 byte urutan). Goroutine penulis mengambil dari Subscribe(), menulis per batch (200 entri atau 2 detik). Retensi 30 hari dibersihkan tiap jam, hanya menghapus prefix yang kedaluwarsa. Agregat (total request, total blokir, blokir per kategori, per layanan) disimpan di memori dan dipersist tiap menit ke bucket "meta", sehingga bertahan setelah restart meski entri mentahnya sudah terhapus retensi.
- **keputusan**: "MB tersimpan" adalah ESTIMASI (jumlah blokir dikali rata-rata ukuran asumsi 50 KB), bukan pengukuran. API mengembalikan konstanta asumsi (avg_bytes_per_block) supaya UI bisa menampilkannya sebagai estimasi, bukan fakta.
- **keputusan**: kategori pemblokiran (malware, parental, safesearch, blocked_service, filter_list, other) berasal dari Reason filtering yang sudah ada. Pemisahan iklan vs pelacak secara spesifik BELUM ada, karena butuh metadata kategori per daftar filter yang belum ada di Sluice.
- **endpoint baru**: GET /control/activity/summary (total, per kategori, estimasi MB tersimpan), GET /control/activity/services (daftar layanan terurut jumlah request), GET /control/activity/entries (detail per entri, parameter service, limit, before, untuk paging).
- **verifikasi**: go build ./... lolos. go vet ./... lolos tanpa temuan. go test ./internal/querylog/... ./internal/filtering/... ./internal/home/... semua lolos.
- **verifikasi**: binary dibangun dan dipasang (sha256 52db35e7dd1b4e4d). UI tidak diubah di tahap ini, jadi tidak perlu embed-ui ulang.
- **limitasi**: belum diuji di server yang berjalan (perlu restart). Belum ada UI. Agregat per layanan bersifat kumulatif sejak fitur ini aktif, bukan jendela bergulir 30 hari — hanya entri mentah (untuk tampilan detail) yang mengikuti retensi 30 hari.
- **status**: tahap 1 (fondasi penyimpanan) selesai dari sisi kode. Tahap 2 (UI Statistics, Home, App/Services mirip Android) dan tahap 3 (Settings sebagai dialog, integrasi GeoIP) belum dikerjakan.

### Tahap 2 — halaman Statistics (2026-10-23)

- **perubahan (UI)**: halaman baru Statistics (grup Overview di sidebar). StatCards (requests, blocked, block rate, data saved estimasi), kartu "Blocked by reason" per kategori, dan dua TopList yang dipakai ulang dari dashboard: "Apps & services by requests" dan "Apps & services blocked", keduanya dari endpoint /control/activity/*.
- **keputusan**: tidak membuat ulang komponen. TopList dan StatCards yang sudah ada di dashboard dipakai lagi, sesuai pola "see all" yang sudah dibangun (openTopDetail/TopPage).
- **keputusan**: halaman secara eksplisit menjelaskan di UI bahwa Sluice hanya melihat DNS, bukan isi halaman, jadi tidak ada pemisahan iklan vs pelacak yang presisi, dan "data saved" ditandai sebagai estimasi.
- **verifikasi**: typecheck dan build UI lolos. Binary dibangun dan dipasang (sha256 014622790848fd55).
- **limitasi**: belum diuji di browser. Halaman Home/Protection ala Android (tahap 2 lanjutan) dan Settings sebagai dialog (tahap 3) belum dikerjakan.

### Auto-download aset (GeoIP) dan status WARP (2026-10-23)

- **koreksi**: penyimpanan aktivitas (tahap 1) sebelumnya saya sebut "SQLite", padahal implementasinya bbolt. Dicek di source go.etcd.io/bbolt: setiap transaksi Update() di-fsync (fdatasync) sebelum commit selesai, kecuali NoSync diset true (tidak diset di Sluice). Jadi sudah aman dari force restart tanpa WAL. Tidak dilakukan migrasi ke SQLite asli, karena tidak menambah keamanan data, hanya menambah dependency.
- **perubahan (backend)**: internal/home/assets.go (baru). assetManager mengecek aset terkelola (GeoIP city DB-IP Lite dan 5 file RIR) saat start, mengunduh yang belum ada, lalu mengecek ulang tiap 6 jam untuk yang masih gagal atau hilang (self-heal, tidak mengunduh ulang yang sudah valid).
- **keputusan**: WARP TIDAK diunduh/dipasang otomatis oleh Sluice. Itu paket sistem yang butuh root, dan proses Sluice tidak pernah punya privilege itu. Statusnya hanya dibaca (warp-cli ada atau tidak) dan dilaporkan di /control/assets/status sebagai aset "unmanaged".
- **perubahan**: direktori aset = <dirname(workDir)>/geoip, sama persis dengan lokasi unduhan manual sebelumnya (~/.local/share/sluice/geoip). Dikonfirmasi lewat tes sementara: 6 file yang sudah ada (dbip city 127 MB + 5 file RIR) semuanya terdeteksi "present" dengan ukuran byte yang cocok, jadi TIDAK diunduh ulang.
- **verifikasi download city DB**: nama file menyertakan bulan (dbip-city-lite-YYYY-MM.mmdb). Kalau bulan berjalan belum terbit, otomatis coba bulan sebelumnya. Validasi: ukuran file dan penanda "MaxMind.com" di akhir file; gagal validasi berarti file dihapus dan dianggap gagal, dicoba lagi 6 jam kemudian.
- **endpoint baru**: GET /control/assets/status (daftar aset dan statusnya), POST /control/assets/refresh (cek ulang sekarang, tidak menunggu 6 jam).
- **verifikasi**: go build ./... lolos, go vet ./... lolos, go test ./internal/home/... lolos. Tes manual (dihapus setelah dipakai) mengonfirmasi deteksi file yang sudah ada benar, byte-per-byte.
- **verifikasi**: binary dibangun dan dipasang (sha256 cc37c52643ab5955). Tidak ada perubahan UI di langkah ini.
- **limitasi**: belum diuji lewat server yang berjalan (perlu restart). GeoIP yang sudah terdeteksi "present" belum dipakai fitur apa pun — baru terdeteksi dan terjaga tetap ada, belum diintegrasikan ke query log atau statistik.

### Tahap 2 lanjutan — Protection modules di Dashboard (2026-10-23)

- **keputusan**: sesuai arahan pengguna ("tabs protection bisa menyesuaikan isi yang ada sekarang"), TIDAK membuat halaman Protection baru yang mengulang kontrol yang sudah ada. Sebagai gantinya, Dashboard (setara "Home") mendapat kartu "Protection modules": baris status untuk Filtering, Safe browsing, Parental, Safe search, dan WARP, memakai data yang SAMA dengan yang sudah dipakai halaman masing-masing (filteringStatus, safeBrowsingStatus, parentalStatus, safeSearchStatus, warpStatus). Tidak ada state baru atau sumber kebenaran kedua.
- **perubahan (UI)**: apps/web/src/pages/dashboard/components/ProtectionModules.tsx (baru). Setiap item bisa diklik, membuka halaman yang punya kontrol aslinya (filters atau settings).
- **keputusan**: "Apps" ala Android dipetakan ke Statistics (Apps & services by requests/blocked) yang sudah dibangun, bukan halaman app-management baru, karena Sluice tidak punya data per-aplikasi (hanya per-layanan dari domain).
- **verifikasi**: typecheck dan build UI lolos. Binary dibangun dan dipasang (sha256 1fda16deac9402c4).
- **status tahap 2**: Statistics (selesai), Dashboard dengan Protection modules (selesai). Settings sebagai dialog (tahap 3) dan integrasi GeoIP ke tampilan belum dikerjakan.

### Rombak UI/UX: Settings jadi dialog, sidebar dipangkas, dashboard dirapikan (2026-10-23)

- **perubahan (UI)**: komponen Dialog baru di @adguard/ui (packages/ui/src/components/Dialog), dibangun di atas elemen native <dialog> (showModal/close), sehingga focus trap, Esc-to-close, dan klik-backdrop-untuk-tutup didapat gratis tanpa pustaka tambahan.
- **perubahan (UI)**: Settings sekarang dialog ("windows popup"), dibuka lewat ikon gear baru di top bar (setiap halaman), bukan lagi item sidebar. Konten Settings hanya dipasang ke DOM saat dialog terbuka (dibungkus <Show>), supaya polling status (WARP, safe search, dll) berhenti saat dialog ditutup, tidak berjalan terus di background.
- **perubahan (UI)**: "Logs & stats" (pengaturan retensi query log dan statistik) digabung ke dalam dialog Settings sebagai bagian dari halaman yang sama (reuse komponen LogsPage apa adanya, tidak ditulis ulang), dan dihapus dari sidebar.
- **perubahan (UI)**: sidebar dari 15 item jadi 13: Overview (Dashboard, Query log, Statistics, Insights, Traffic), Protection (Filters, Blocked services, Clients, Profiles), Network (DNS, Encryption, DHCP, Diagnostics), System (Config). Settings dan Logs & stats tidak lagi di sidebar.
- **perubahan (UI)**: ProtectionModules (kartu di Dashboard) dirombak dari baris horizontal sempit (menyebabkan teks "Safe browsing" patah aneh, terlihat berantakan di screenshot pengguna) menjadi grid tile vertikal (ikon di atas, label di tengah, status pill di bawah), responsif tanpa wrap aneh.
- **perubahan (UI)**: Dashboard dirampingkan. Empat kartu daftar (Top blocked domains, Top queried domains, Top clients, Upstream latency) DIPINDAH dari Dashboard ke Statistics, karena sudah tumpang tindih dengan tujuan halaman itu. Dashboard sekarang hanya: toggle proteksi, Protection modules, 4 angka ringkas, grafik 24 jam, dan satu tombol "View domains, clients, and services in Statistics".
- **perubahan**: apps/web/src/app/settingsDialog.ts (baru), signal kecil untuk status buka/tutup dialog Settings, dipakai App.tsx dan ProtectionModules (klik modul Safe browsing/Parental/Safe search/WARP membuka dialog, bukan pindah halaman).
- **verifikasi**: typecheck dan build UI lolos. Binary dibangun dan dipasang (sha256 64c056efefe5fdfa).
- **limitasi**: URL langsung #/logs dan #/settings sekarang menampilkan Not Found, karena keduanya bukan lagi route sidebar. Settings hanya bisa dibuka lewat ikon gear di top bar.
- **limitasi**: belum diuji di browser. Konsolidasi lanjutan (misalnya melebur Insights atau Traffic ke Statistics) belum dilakukan — ditahan karena berisiko lebih tinggi dan belum diminta.

### Animasi dialog dari trigger, dan Settings jadi dua panel (2026-10-23)

- **perubahan (UI, reusable)**: packages/ui/src/motion/originFromTrigger.ts (baru). Fungsi matematika murni: dari dua DOMRect (panel dan trigger), menghasilkan titik transform-origin relatif ke panel. Diekspor dari @adguard/ui, dipakai Dialog, dan siap dipakai komponen lain (menu, popover) nanti tanpa menulis ulang.
- **perubahan (UI)**: Dialog dirombak agar animasi buka DAN tutup sama-sama tumbuh/menyusut dari tombol yang memicunya (dideteksi lewat document.activeElement saat dialog dibuka). Event "cancel" bawaan <dialog> (dipicu Esc) ditahan dengan preventDefault, supaya Esc juga lewat animasi yang sama, bukan langsung tertutup. prefers-reduced-motion dihormati: kalau aktif, dialog langsung tertutup tanpa menunggu animationend (dicegah macet).
- **perubahan (UI)**: Dialog dapat prop size ("md" 560px default, "lg" 820px). Settings dipanggil dengan size="lg".
- **perubahan (UI)**: SettingsPage dirombak dari satu kolom panjang jadi dua panel: nav kategori di kiri (General, Protection, WARP, Data & logs, About), konten di kanan. Terinspirasi dari pola Spotify desktop settings yang ditunjukkan pengguna. Di layar sempit (<640px) nav jadi baris chip yang bisa discroll horizontal di atas konten.
- **keputusan**: TIDAK menambahkan Tailwind CSS. Sistem token CSS custom-properties yang sudah dipakai konsisten di seluruh adguard-next (--surface, --motion-*, --radius-*, dll) sudah memberi manfaat yang sama (konsistensi, tema terang/gelap otomatis), dan menambah Tailwind tanpa migrasi penuh hanya akan jadi dua sistem styling paralel yang membingungkan. Kalau pengguna tetap ingin Tailwind, perlu disepakati dulu sebagai migrasi penuh, bukan tambahan sebagian.
- **keputusan**: tidak mendalami source code proyek liner/ (Electron app terpisah, stack berbeda). Cukup dipakai sebagai referensi visual (rail ikon minimal, kartu gelap elevated) dari screenshot yang dikirim pengguna.
- **verifikasi**: typecheck dan build UI lolos. Binary dibangun dan dipasang (sha256 cd5b3585ab634c0e).
- **limitasi**: belum diuji di browser. "Minimkan semua tabs, nanti banyak di settings" sebagai arah besar — dua-panel Settings ini fondasinya, tapi belum ada halaman sidebar LAIN yang dipindah masuk ke Settings di langkah ini (hanya Logs & stats, dari sebelumnya).

### Query log jadi popup, perbaikan id baris, tooltip reusable, animasi masuk (2026-10-23)

- **perbaikan (bug nyata)**: model.ts toRow() sebelumnya memakai id berbasis posisi (`${time}-${index}`). Setiap entri live baru masuk di depan array, SEMUA baris lain ikut bergeser index, jadi id SEMUA baris berubah tiap kali — merusak keyed-diffing <For> (render ulang semua baris tiap entri baru) dan bisa membuat panel detail yang sedang terbuka tiba-tiba menunjuk baris lain. Diganti id dari isi sendiri: `${time}|${domain}|${type}`.
- **perubahan (UI)**: panel detail Query log (QueryDetail) sekarang dialog popup (pakai Dialog yang sama dengan Settings, animasi tumbuh dari baris yang diklik), bukan lagi terpasang inline mendorong tabel ke bawah.
- **perubahan (UI, reusable)**: utilitas tooltip CSS murni (atribut `data-tooltip="teks"`, tanpa JS, tanpa komponen pembungkus) ditambahkan ke base.css @adguard/ui. IconButton otomatis memakainya dari prop `label` yang sudah wajib ada, jadi SETIAP tombol ikon di seluruh aplikasi (close dialog, gear Settings, sign out, hapus di Blocked services/DHCP, dll) langsung dapat tooltip tanpa perubahan di tiap pemanggil.
- **perubahan (UI)**: baris query log baru dari live stream animasi masuk dari atas (translateY tempat ia muncul di daftar), dengan penanda newIds (Set id yang datang dari SSE) supaya animasi HANYA main sekali untuk baris yang benar-benar baru, tidak replay saat filter berubah atau render ulang.
- **keputusan (scope)**: tooltip baru otomatis untuk IconButton (cakupan luas, satu perubahan). TIDAK melakukan audit tooltip untuk setiap elemen di seluruh aplikasi — itu butuh tinjauan satu per satu yang belum dikerjakan.
- **keputusan (scope)**: animasi KELUAR/hilang untuk baris yang tersaring filter TIDAK dikerjakan. Itu butuh pustaka transisi (solid-transition-group) yang belum terpasang — keputusan dependency baru, belum diminta eksplisit, jadi ditahan dan dilaporkan sebagai batas, bukan ditambahkan diam-diam.
- **verifikasi**: typecheck dan build UI lolos. Binary dibangun dan dipasang (sha256 b2e98e73c681687b).
- **limitasi**: belum diuji di browser.

### Blocked services dirapikan, dan kunci scroll belakang saat popup terbuka (2026-10-23)

- **perubahan (UI)**: BlockedServicesPage dirombak. Tambah pencarian layanan, hitung jumlah yang diblokir, header grup diperbaiki (dulu "Ai", sekarang "AI" lewat peta singkatan), grup kosong hasil pencarian disembunyikan. Daftar layanan per grup diganti dari list satu kolom jadi grid tile (ikon, nama, switch) yang lebih padat dan lebih mudah dipindai untuk puluhan layanan.
- **perbaikan (bug nyata)**: halaman di belakang dialog/popup masih bisa di-scroll selagi popup terbuka — `showModal()` bawaan browser TIDAK otomatis mengunci scroll body di semua browser. Diperbaiki di Dialog: body dikunci (`overflow:hidden`) saat dialog manapun terbuka, dengan penghitung (reference count) supaya aman kalau ada lebih dari satu dialog, dan dilepas tepat di event "close" native (satu titik yang dilewati semua jalur tutup). Body isi dialog sendiri (`.ui-dialog__body`) tetap bisa di-scroll seperti biasa.
- **verifikasi**: typecheck dan build UI lolos. Binary dibangun dan dipasang (sha256 4d8962f9690295e0).
- **limitasi**: belum diuji di browser.

### Bug: toggle proteksi lambat berlaku karena cache DNS tidak dibersihkan (2026-10-23)

- **laporan pengguna**: setelah toggle ChatGPT off/on di Blocked services, chatgpt.com masih tidak bisa dibuka ("your connection is not safe"), dan baru bisa diakses setelah beberapa detik.
- **verifikasi**: dig langsung ke Sluice menunjukkan chatgpt.com resolve normal ke IP asli (172.64.155.209, 104.18.32.47) saat tidak diblokir. blocking_mode Sluice adalah "default" (0.0.0.0/::), bukan custom_ip, jadi peringatan sertifikat kemungkinan gejala terpisah/browser, belum terkonfirmasi penuh — butuh kode error persis dari Brave untuk dipastikan.
- **root cause terkonfirmasi di kode**: handleBlockedServicesSet (dan 16 handler lain di internal/filtering yang memanggil ConfModifier.Apply — safe search, rewrites, filtering rules, dll) mengubah config lalu memanggil ConfModifier.Apply(ctx), yang HANYA menulis config ke disk. TIDAK ADA pembersihan cache DNS. Query yang sempat di-cache sebagai diblokir (0.0.0.0) sebelum toggle tetap dijawab dari cache sampai TTL cache itu habis — walau filter sudah berubah dan berlaku untuk query baru. Ini penyebab pasti gejala "lambat, baru jalan setelah beberapa detik".
- **perbaikan (root cause, satu titik untuk semua pemanggil)**: internal/dnsforward/http.go menambah method ekspor Server.ClearCache() (dipakai juga oleh handler /control/cache_clear yang sudah ada, tidak duplikasi logic). internal/home/config.go: defaultConfigModifier.Apply (SATU implementasi yang dipakai oleh ke-17 titik pemanggil tadi, plus DHCP) memanggil globalContext.dnsServer.ClearCache() (nil-guarded untuk startup awal) setelah menulis config. Jadi toggle apa pun yang lewat ConfModifier sekarang benar-benar langsung berlaku, bukan cuma untuk query baru.
- **verifikasi**: go build ./... lolos. go vet ./... lolos. go test untuk internal/home, internal/dnsforward, internal/filtering (dan subpaketnya) lolos. Binary dibangun dan dipasang (sha256 fc0953447ebcaa06).
- **belum terjawab**: penyebab pesan "your connection is not safe" (sertifikat) belum dipastikan — perlu teks/kode error persis dari Brave untuk didiagnosis lebih lanjut, bukan hanya gejala DNS cache.

### UI/UX transformation, tahap 1: design system, IA, command palette (2026-10-23)

- **audit**: [09-ui-ux-audit.md](09-ui-ux-audit.md). Baseline: typecheck dan build lolos, tanpa tes.
- **tokens**: `tokens.css` memakai palet produk (primary #2456A6, container #D9E7FF, surface #F7F8FC, dst), token success/warning, skala 4px, density (`data-density="compact"`), dan warna aksen per grup sidebar. `--primary-container` kini bermakna M3 sebenarnya; hover tombol filled memakai `color-mix`.
- **IA**: 6 grup (Overview, Protection, Devices, Observability, Network services, System). **id rute tidak berubah**, deep link `#/…` utuh. Bottom bar memakai flag `bar`; sisanya lewat palette.
- **UI**: breadcrumb, density di Settings, command palette Ctrl/Cmd+K (navigasi, tema, density, pause/resume proteksi; pause minta konfirmasi, dialog menutup hanya setelah backend menjawab, teks ketikan tidak pernah dieksekusi).
- **sidebar**: ikon khusus per grup (kotak berwarna lembut, penuh saat aktif), `title` berisi penjelasan singkat tiap halaman.
- **grafik dashboard**: sumbu Y rapi + grid, kurva halus, area tipis datar, tooltip yang mengikuti kursor dan tombol panah (label "11h ago", jumlah query, blocked dan persen), penanda "updated HH:MM:SS" dari data terakhir yang diterima (polling 5 dtk).
- **tooltip**: kartu angka dashboard punya ikon dan tooltip berisi angka terkini; tooltip CSS kini membungkus teks panjang. Cakupan: dashboard, sidebar, IconButton. Belum semua elemen di semua halaman.
- **WARP auto-connect (backend)**: `internal/home/warpauto.go`. Saat Sluice start (tunda 5 dtk) dan tiap 30 dtk, bila setelan aktif, tidak ada jeda terjadwal, tidak diputus manual, dan WARP terpasang tapi tidak tersambung, Sluice menjalankan `mode tunnel_only` lalu `connect` (cadangan mode `warp`). Disconnect manual menahan auto sampai connect berikutnya atau restart. Setelan disimpan di `<workDir>/warp-auto.json` (default aktif). Endpoint `PUT /control/warp/auto`, field `auto_connect` di `/control/warp/status`. Toggle "Connect automatically" di Settings > WARP. Drop-in systemd `sluice-dns.service.d/warp.conf` yang sudah ada tetap berjalan dan tidak bentrok (keduanya memakai perintah yang sama).
- **tes**: vitest 68 (kontras WCAG AA light/dark, aksen sidebar 3:1, integritas navigasi, logika palette); Go `TestShouldReconnectWarp`, `TestWarpAutoState_persist`.
- **verifikasi**: `pnpm typecheck/test/build`, `go vet`, `go test ./internal/home ./internal/querylog` lolos. UI dirender di browser terhadap backend tiruan sementara (skrip scratchpad, tidak masuk repo). UI di-embed (`make embed-ui`), binary dibangun dan dipasang di `~/.local/share/sluice/bin/AdGuardHome` (sha256 62b208226e72d7fe; cadangan `AdGuardHome.bak-*`).
- **limitasi**: belum dijalankan terhadap backend asli (service belum direstart, pengguna yang restart). Auto-connect belum diuji end-to-end dengan warp-cli sungguhan. Halaman selain dashboard belum diperiksa visual setelah perubahan token. Time-range dashboard, state per panel, dan pola konfigurasi aman adalah tahap berikutnya.

### Sidebar minimize/expand, tooltip halaman Traffic (2026-10-23)

- **perubahan (UI)**: sidebar punya tombol "Minimize sidebar" yang mengecilkan drawer jadi kolom ikon 80px dan membukanya lagi (pilihan disimpan di localStorage `sluice.sidebar`, animasi lebar mengikuti `--motion-base`, hormati reduced-motion). Konten kini rata kiri dengan lebar maksimum tetap (1200px), jadi jarak ke sidebar dekat dan lebar konten tidak berubah saat sidebar diminimalkan.
- **perubahan (UI)**: halaman Traffic: grafik punya tooltip hover/panah (waktu, download, upload) dan kursor garis; kartu dan baris (Download, Upload, Total, Latency, Loss, Protocol, Colo, Handshake, Physical link) punya tooltip penjelasan lewat prop `hint` baru di `Card` dan `ListItem`.
- **verifikasi**: typecheck, 68 tes, build lolos; dirender terhadap backend tiruan (sidebar diminimalkan). Tooltip Traffic belum dilihat di browser (butuh data `/traffic` asli). UI di-embed dan binary dipasang ulang (cadangan `AdGuardHome.bak-*`).

### Rombak tampilan, GeoIP negara tujuan (2026-10-23)

- **perubahan (UI, kerangka)**: latar abu lembut berisi sidebar, dan satu panel utama berpinggir tipis (1px) bersudut membulat (`--radius-xl`). Kartu putih berpinggir tipis dan radius kecil, jadi tiap blok terpisah jelas. Margin/gap memakai token density. Konten memenuhi panel (maks 1440px), rata kiri.
- **perubahan (UI, header)**: top bar punya breadcrumb, judul, dan satu kalimat penjelasan halaman (dari `hint` tujuan navigasi), garis pemisah bawah, dan tetap menempel saat scroll.
- **perubahan (UI, ikon)**: ikon warna-warni per grup dan kotak tinted dihapus (terlihat generik). Ikon sidebar polos satu warna; aktif = indikator `primary-container` yang **meluncur** antar item (tanpa animasi saat pertama muncul). Kartu angka memakai ikon kecil polos di samping label; hanya angka Blocked yang berwarna merah.
- **perubahan (UI, sidebar diminimalkan)**: kolom 72px, jarak antar item rapat (2px), judul grup jadi garis tipis.
- **animasi**: blok halaman naik berurutan (40ms), grafik terbuka kiri ke kanan sekali, hover kartu/item, tekan tombol (scale 0.97), ikon sidebar membesar sedikit saat hover. Semua mati bila `prefers-reduced-motion`.
- **GeoIP (backend)**: `internal/home/geoipcountry.go`. DB-IP city yang sudah ada di `~/.local/share/sluice/geoip/dbip` dibuka (maxminddb-golang v2, dependency baru) saat pertama dipakai. Tiap entri query log yang masuk dicari negaranya dari alamat publik pertama di jawaban DNS (`Entry.Answer` kini diteruskan ke subscriber), disimpan di record aktivitas dan agregat `countries`. Endpoint `GET /control/activity/countries`. Jawaban privat/diblokir tidak punya negara. Hanya query setelah restart yang terhitung; riwayat lama tidak punya jawaban tersimpan.
- **GeoIP (UI)**: kartu "Destination countries" di DNS analytics (nama negara lewat `Intl.DisplayNames`), kosong yang jelas bila belum ada data. File RIR belum dipakai.
- **verifikasi**: typecheck, 56 tes UI (tes aksen grup dihapus bersama aksennya), `go vet`, `go test ./internal/home ./internal/querylog` lolos. Dirender di browser terhadap backend tiruan. Animasi meluncur tidak bisa dilihat berjalan di pane yang tersembunyi (clock animasi berhenti); logika indikator terverifikasi lewat geometri. Binary dibangun, di-embed, dipasang.
- **belum**: kontrol rentang waktu dashboard (API stats hanya melayani satu rentang yang diatur retensi), pola konfigurasi aman draft/applying/applied di halaman DNS/Encryption/DHCP, drill-down grafik ke query log, tooltip di semua halaman lain, tes interaksi komponen, penggunaan file RIR.

### Konfigurasi aman (draft/applying/applied/failed) dan drill-down grafik (2026-10-23)

- **pola**: `apps/web/src/app/configApply.ts` (murni: `diffFields`, `derivePhase`, `errorText`), `useConfigApply.ts` (cabang reaktif), `ConfigApplyBar.tsx` (status, ringkasan, dialog tinjauan sebelum → sesudah). Fase diturunkan dari data: `applying` selama request berjalan, `applied` hanya setelah backend menjawab sukses DAN konfigurasi dasar dimuat ulang tanpa selisih, `failed` untuk perubahan yang sama dengan percobaan gagal terakhir (mengedit lagi kembali ke `draft`). Dialog tidak menutup sebelum backend menjawab; saat gagal tetap terbuka dengan pesan dari server dan catatan bahwa pengaturan sebelumnya masih berlaku. Tidak ada rollback buatan sendiri: backend sudah memvalidasi dan menolak sebelum menulis.
- **DNS**: server upstream, cache, ukuran cache, DNSSEC. Validasi: minimal satu upstream, ukuran cache > 0 bila cache aktif.
- **Encryption**: DoH, force HTTPS, server name, port, path sertifikat/kunci (hanya path, tidak ada isi kunci di klien). Validasi port 1–65535 dan path wajib saat aktif. Dialog memperingatkan risiko terkunci dari panel saat Force HTTPS dinyalakan dan bahwa restart diperlukan. Tombol Validate tetap ada.
- **DHCP**: SENGAJA tidak diubah. Halaman tetap hanya-baca (komentar di kode: mengubah rentang alamat bisa memutus jaringan, dan tidak ada endpoint tulis DHCP di klien API). Menambah pola ini ke DHCP butuh keputusan desain terpisah.
- **drill-down**: router kini memahami query di hash (`#/query-log?from=<ms>&to=<ms>`); id halaman tetap tanpa query sehingga navigasi dan deep link lama utuh. Klik atau Enter pada titik grafik dashboard membuka Query log pada jam/hari itu (`older_than` di server + filter jendela di klien), dengan banner "Show all". Batas: maksimal 200 entri per permintaan.
- **tes**: vitest 71 (konfigurasi: diff, fase, galat; router: parse/build hash; jendela waktu per titik grafik).
- **verifikasi**: typecheck/test/build lolos; di browser terhadap backend tiruan: edit → draft → tinjau → gagal (pesan server, dialog terbuka, pengaturan lama utuh) → edit → berhasil (Applied, baseline termuat ulang); klik titik "11h ago" membuka query-log 10:00–11:00 dengan 5 baris. UI di-embed dan binary dipasang.
- **belum**: Encryption belum diuji di browser (hanya kompilasi + logika bersama); animasi tutup dialog tidak teramati di pane tersembunyi; Filters/Blocked services/Clients belum memakai pola ini; rentang waktu dashboard butuh dukungan backend.

### Tanpa garis pembatas (2026-10-23)

- **keputusan**: pemisahan hanya lewat lapisan warna permukaan, tanpa border/outline: latar app `surface-container`, panel utama `surface-container-lowest`, kartu dan kartu angka `surface-container-low`, tile/chip di dalam kartu `surface-container`. Dark: `surface-container-low` dinaikkan ke #131c31 supaya kartu terbaca di atas panel.
- **dihapus**: border panel, kartu, kartu angka, top bar (garis bawah), bilah apply (kini bayangan lembut + `surface-container-high`), garis antar baris `ListItem` dan query log (diganti hover), border chip, outline tombol outlined (kini tonal), ring tooltip grafik (kini bayangan lembut), garis pemisah sidebar yang diminimalkan (kini hanya jarak). Dipertahankan: garis bawah fokus input, bentuk switch, dan border merah untuk galat.
- **perbaikan**: indikator aktif sidebar kini diukur ulang lewat ResizeObserver dan `document.fonts.ready`, karena font ikon yang terlambat dimuat membuatnya melenceng.
- **tes**: 81 tes, termasuk kontras teks pada permukaan kartu/panel baru (light dan dark).
- **verifikasi**: dirender light dan dark terhadap backend tiruan (animasi dimatikan untuk tangkapan layar karena pane tersembunyi membekukan clock animasi). UI di-embed, binary dipasang.

### Pola konfigurasi aman di Custom rules, Blocked services, Clients (2026-10-23)

- **Custom rules** (Filters): draft → tinjau (aturan ditambah/dihapus) → apply → applied/failed. Peringatan bahwa seluruh daftar diganti dan satu aturan memengaruhi semua klien. Galat sintaks dari server tampil di dialog, daftar lama di server tetap utuh.
- **Blocked services**: pilihan kini draft, bukan langsung berlaku per switch; ditinjau sebagai "Now blocked / No longer blocked", lalu diterapkan sekaligus. Satu permintaan menggantikan seluruh daftar, jadi ini juga mengurangi permintaan berulang.
- **Clients (form Edit)**: nama dan "Always filter" memakai bilah yang sama; nama kosong ditolak sebelum dikirim; setelah sukses editor menutup dan halaman menampilkan banner "<nama> updated."
- **sengaja tidak diubah**: baris blocklist/allowlist (toggle, hapus, tambah), toggle filtering per klien, tambah/hapus klien. Itu aksi per item yang sudah menunggu jawaban server sebelum tampilan berubah dan sudah punya konfirmasi dua langkah untuk hapus; memaksa alur draft di sana hanya menambah klik.
- **tes**: 83 (menambah `diffSets`). Typecheck dan build lolos.
- **verifikasi di browser (backend tiruan)**: Blocked services: toggle → draft → tinjau → applied, server berisi youtube+tiktok. Custom rules: aturan buruk ditolak (pesan server, status Failed, daftar server tidak berubah), lalu aturan valid diterapkan (Applied, 2 aturan). Form Edit Clients belum dicoba di browser (hanya kompilasi). UI di-embed dan binary dipasang.

### Rule Impact Lab, DNS Performance Lab, Threat Context, sinyal anomali (2026-10-23)

- **audit**: sudah ada: snapshot config + diff + validasi (`/config/impact`) + rollback + redaksi kredensial, terpisah dari data query log (D); anomali domain baru/DGA di Insights; diagnostik resolver dan upstream (F sebagian). Belum ada: replay riwayat untuk aturan, persentil latensi, konteks blokir.
- **sumber data**: penyimpanan aktivitas (`activity.db`, retensi 30 hari). `querylog.Entry` kini membawa `Cached`, `Rule`, `ListID`; record aktivitas menyimpan `rcode`, `cached`, `rule`, `list_id`. Record lama tidak punya field itu, jadi cache/rcode/aturan baru terisi untuk query setelah restart.
- **A. Rule Impact Lab** (`ruleimpact.go`, `POST /control/filtering/impact`, hanya membaca): replay query 7 hari terakhir terhadap daftar aturan kustom usulan dengan engine urlfilter yang sama (mesin mandiri): query yang dulu diizinkan dan akan diblokir (query, domain, 10 teratas, jumlah klien), query yang diblokir aturan yang dihapus dan tak lagi diblokir, aturan duplikat, dan konflik blokir vs pengecualian. Tampil di dialog Review Custom rules. Batasan ditulis di UI: hanya aturan kustom (blocklist, tag klien, modifier `$client` tidak dievaluasi), dan riwayat bukan jaminan.
- **B. Threat Context** (`GET /control/activity/domain`): di detail query yang diblokir: berapa kali diminta, pertama/terakhir terlihat, klien teratas, aturan dan daftar filter yang cocok beserta waktu update daftar. Tidak memakai intelijen ancaman eksternal, dan teks sumber menyatakan itu: blokir = aturan cocok, bukan terbukti berbahaya.
- **C. DNS Performance Lab** (`GET /control/performance`, halaman baru "DNS performance" di Observability): p50/p95/p99/maks (tanpa query yang diblokir, dan terpisah untuk yang tak ter-cache), cache hit ratio (hanya yang tercatat), qps rata-rata dan puncak 10 detik, hitungan SERVFAIL/NXDOMAIN/REFUSED/NODATA/NONE, timeline 30 irisan (batang = jumlah, garis = p95, irisan berisi galat diwarnai), serta RSS, heap, goroutine, dan CPU% proses (CPU dihitung antar permintaan; -1 sampai ada dua sampel, hanya Linux).
- **E. Sinyal anomali** (`app/signals.ts`): lonjakan NXDOMAIN (≥10% dan ≥3× baseline), lonjakan qps (≥3×), p95 melambat (≥3× dan ≥100 ms), banyak respons gagal (≥5%). Baseline = rata-rata 24 jam dari data yang sama; minimal 100 query sekarang dan 500 baseline, kalau kurang tidak ada sinyal. Setiap sinyal menampilkan kemungkinan penyebab (bukan kesimpulan) dan dinyatakan bukan ancaman terkonfirmasi. Belum ada deteksi klien yang mengulang query.
- **D. Config Vault**: tidak ada perubahan; fiturnya sudah ada (lihat audit). **F. DNS Command Center**: belum dibuat; bahan sudah ada (`/diagnostics/resolver`, `/diagnostics/upstream`, `/filtering/check_host`) tapi belum disatukan, dan perlu desain batas konkurensi dan timeout.
- **tes**: Go: `TestAnalyzeRuleImpact_*` (memakai urlfilter sungguhan), `TestFindDuplicatesAndConflicts`, `TestBuildDomainContext`, `TestPercentile`, `TestSummarizePerf*`; UI 88 tes (menambah `detectSignals`). `go vet`, tes `internal/home`, `querylog`, `filtering` lolos.
- **verifikasi**: halaman Performance dan panel dampak dirender di browser terhadap backend tiruan (angka tiruan, hanya untuk memeriksa tampilan). Analyzer belum diuji pada data nyata karena `activity.db` belum ada di data dir (service masih memakai binary lama); hasilnya baru terlihat setelah restart dan beberapa menit lalu lintas. Perbaikan terpisah: chip memakai `border: 0` (border bawaan tombol muncul setelah garis dihapus).

### DNS Command Center, banner bernada, dan penilaian roadmap engine (2026-10-23)

- **DNS Command Center** (halaman baru, System): lookup A/AAAA/CNAME ke hingga 4 resolver sekaligus dan perbandingan hasil (`POST /control/diagnostics/lookup`, `dnsforward/lookupdiag.go`); uji aturan usulan terhadap host tanpa menyimpan (`POST /control/filtering/test_rules`); pemeriksaan terhadap filter aktif (`/filtering/check_host`, hanya membaca); kegagalan terbaru dari query log. Batas terkontrol: nama host divalidasi (bukan IP), hanya tipe A/AAAA/CNAME, maks 4 resolver, 4 pertukaran bersamaan, timeout 5 dtk per pertukaran dan 15 dtk total, memakai rate limit diagnostik yang sama, maks 20 host per uji aturan, dan tidak ada jalur tulis konfigurasi. Selisih jawaban antar resolver ditandai sebagai "berbeda", bukan "salah" (CDN/geo normal).
- **banner**: sebelumnya semua `Banner` merah, termasuk "Saved 2 rules." dan "Loading…". Kini nada info/sukses/galat (otomatis dari awal/akhir pesan, bisa diatur lewat prop `tone`), `role="alert"` hanya untuk galat.
- **penilaian**: lihat [10-engine-roadmap.md](10-engine-roadmap.md) untuk status nyata usulan A–H dan spesifikasi konsol, serta urutan kerja yang disarankan. Tidak ada kode engine yang diubah.
- **tes**: Go `TestValidLookupName`, `TestRunLookups_boundedAndOrdered` (batas konkurensi diukur, jalan dengan `-race`), `TestRunLookups_timeoutIsClassified`, `TestTestRules`; UI 96 tes (nama host, parsing, banner).
- **verifikasi**: halaman Command Center dirender dan dijalankan terhadap backend tiruan (jawaban tiruan); endpoint Go diuji dengan upstream palsu, belum terhadap resolver sungguhan. UI di-embed dan binary dipasang.

### Gap audit spec master, butir 1–7 (2026-10-23)

- **diubah**: code splitting per rute + pembatalan GET saat rute berganti; `Skeleton`, `StaleNote`, polling mempertahankan data valid terakhir; `Checkbox`, `RadioGroup`, `Popover`, penempatan tooltip sadar-viewport; menu kolom query log + semantik tabel; halaman WARP (panel dipakai bersama Settings); ringkasan teks grafik; rute `warp` + command palette.
- **verifikasi**: typecheck, 100 tes, build lolos; entry JS 68.7 kB (gzip 24.7). Di browser terhadap backend tiruan (tidak disimpan di repo): popover kolom terbuka dan terjepit di viewport, menyembunyikan kolom Client mengubah grid dan tersimpan, Esc menutup popover, halaman WARP dirender.
- **belum**: RadioGroup belum dipakai; tidak diuji dengan pembaca layar; tanpa virtualisasi query log; stale note belum di semua halaman; UI belum di-embed ke binary Go (build `adguard-next` saja).

## 2026-10-24 — Satu UI, pemasang, perbaikan Statistics, Packet view
- **UI:** `client/` dan `client_v2/` dihapus dari `Adguardhome`; `adguard-next` UI satu-satunya. Makefile: target `ui-deps`, `ui-typecheck`, `ui-test`, `ui-build` (menggantikan `js-*`). `.twosky.json` dan workflow `.github` bawaan upstream dihapus; CI baru di `.github/workflows/ci.yaml` (akar proyek).
- **Docker:** berkas dan target `build-docker` dihapus.
- **Go:** naik ke 1.27.3 (GO-2026-6809). Perbaikan: `ClearCache` aman saat server tertutup, batas unduhan aset, `speedtest/config` melaporkan gagal simpan.
- **Realtime:** `GET /control/stream` (SSE, 1 detik) dengan counter, status proteksi, dan `rev` per sumber data; Dashboard, Traffic, Performance, Statistics memakainya dan jatuh ke polling bila putus.
- **Statistics/Performance kosong:** penyimpanan aktivitas tidak pernah mulai (query log belum ada saat handler didaftarkan). Kini mulai di `startDNSServer`, dengan backfill sekali jalan dari query log saat `activity.db` baru dibuat.
- **Packet view:** `GET /control/querylog/packet` mendekode jawaban tersimpan (pohon, rentang byte, expert info); inspector pohon + hex di detail query.
- **UI:** transisi halaman searah (View Transitions), gradasi/vignette halus, About rinci, jendela Settings berukuran tetap (3 pilihan), sign-in dengan info lupa kata sandi, nilai rata-rata respons (detik → ms) diperbaiki, render-ulang penuh pada polling diganti pembaruan di tempat.
- **Jaringan:** `ipv6.ignore-auto-dns yes` pada "Wired connection 8" (nameserver IPv6 kedua di resolv.conf berpotensi membocorkan DNS). Unit yang berjalan adalah `sluice-dns.service`; usulan `After=warp-svc` tidak diterapkan.
- **Pemasang dan rilis:** `install.sh`, `release.sh`, dokumen 14. Lihat 14 untuk yang sudah dan belum diuji.
- **Installer:** `--from-source` (bangun sebagai `SUDO_USER`, bukan root) dan fallback otomatis saat rilis tidak ada.
- **Repositori baru:** `git init` di `sluice/` (cabang `main`), riwayat upstream dipindah ke `Adguardhome/.git.upstream/`. Tes `home` tidak lagi mengunduh GeoIP ke pohon sumber (`assetsMgr.start("")` kini tidak melakukan apa pun). Commit awal lokal, belum di-push.

## 2026-12-19 — Privacy, Snowflake, iBlock, panel Material 3
- **Lambat:** upstream Quad9 tidak terjangkau lewat WARP; diganti AdGuard unfiltered (parallel).
- **Panel:** lag (font luar diganti lokal), query log live (SSE tidak di-gzip), restyle Material 3, snackbar, dashboard DNS dan iBlock.
- **Server:** Snowflake v2.15.5 tertanam, cek situs, endpoint iBlock, pengecualian dan protokol WARP, versi 1.1.0.
- **iBlock:** 1.1.0 sampai 1.3.1 (lihat `CHANGELOG.md` dan dokumen 15).
- **Keamanan:** tiga temuan pemeriksaan otomatis ditutup (rentang alamat cek situs, sinyal mati pengacak, pesan dari halaman).
- **Sistem:** DNS dikunci lewat drop-in NetworkManager; binary dipasang di `~/.local/share/sluice/bin`, cadangan `*.bak-20261219-*`.
- **Belum:** push GitHub (token `gh` tidak berlaku); iBlock belum diuji menyeluruh di profil Brave harian; De-AMP, zapper, dan ikon peringatan belum diuji.
- **Malam:** popup ala Shields, tab Leak test, gaya dashboard, tabel iBlock disamakan. Temuan: Shields di profil uji menyamarkan hasil blokir iBlock.


## 2026-12-25 — Trafik per aplikasi, query log, privasi, enkripsi

- Perubahan: daftar lengkap di `CHANGELOG.md` (1.3.0); rincian dan batasan di `16-traffic.md`.
- Temuan: sesi ETW tanpa pembaca (proses dimatikan paksa) membuat sesi lain berhenti menerima event. Diatasi dengan satu nama sesi tetap yang diambil alih saat start.
- Verifikasi: tes Go (Windows) dan 114 tes UI lolos; unduhan 2.000.000 B terhitung 2.009.518 B; dipasang ke service Windows, DNS dan panel merespons.
- Belum diuji: trafik per aplikasi di Linux (belum ada); sertifikat wizard belum dipakai dari perangkat lain.
