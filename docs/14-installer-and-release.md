# 14 — Pemasang dan rilis

Tanggal: 2026-10-24. Berkas: `install.sh` dan `release.sh` di akar proyek (`sluice/`).

## Pemasang (`install.sh`)
Harus dijalankan dengan `sudo`. Tanpa root, pemasangan nyata berhenti dengan pesan. Hanya `--help` dan `--dry-run` yang boleh tanpa root.

```bash
sudo ./install.sh --admin-user alice                       # unduh rilis terbaru, kata sandi ditanya
sudo ./install.sh --binary ./sluice --password-file pw.txt # pakai binary lokal
sudo --preserve-env=PATH ./install.sh --from-source --admin-user alice   # bangun dari sumber, tanpa rilis
./install.sh --dry-run --admin-user alice --with-warp --accept-warp-tos
sudo ./install.sh --uninstall [--purge]
```

### Yang dilakukan
1. Memeriksa prasyarat: Linux, systemd, `curl`, `sha256sum`, `tar`, dan port DNS/web yang kosong.
2. Mengunduh `sluice_linux_<arch>.tar.gz` dan `SHA256SUMS` dari rilis GitHub, memverifikasi SHA-256, lalu mengekstrak. `--sha256` mengunci nilai dari sumber lain; tanpa itu, checksum berasal dari tempat yang sama dengan arsipnya (menangkap unduhan rusak, bukan rilis yang disusupi).
3. Membuat pengguna sistem `sluice` (tanpa login), `/opt/sluice/bin`, `/var/lib/sluice`, `/var/log/sluice`.
4. Menulis `sluice.service` (berjalan sebagai `sluice`, hanya `CAP_NET_BIND_SERVICE`, `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, dan pembatasan lain), lalu `enable` (otomatis menyala saat boot) dan `restart`.
5. Membuat akun admin lewat API setup server sendiri. Kata sandi dikirim lewat stdin, tidak lewat argumen perintah, dan disimpan server sebagai hash. Alamat web default `127.0.0.1:3000` (tidak terbuka ke jaringan).
6. Mengatur upstream (default: Quad9 DoH) dan bootstrap lewat API, lalu uji DNS dengan `dig`.
7. Opsional `--set-system-dns`: mengarahkan koneksi NetworkManager aktif ke `127.0.0.1` dan `::1`, dengan cadangan nilai lama di `/var/lib/sluice/nm-backup.txt`.
8. Opsional `--with-warp --accept-warp-tos`: memasang Cloudflare WARP (Debian/Ubuntu), mendaftar, dan memasang drop-in yang menyalakan WARP setelah Sluice aktif (memakai `docs/tools/sluice-setup.sh`). Syarat layanan Cloudflare harus Anda terima sendiri lewat flag.

### Tanpa rilis: bangun dari sumber
`--from-source` membangun UI dan server dari checkout ini (atau, di luar checkout, mengkloning `--repo` dengan `--version`). Pembangunan **tidak pernah berjalan sebagai root**: installer memakai akun yang memanggil `sudo` (`SUDO_USER`), karena `pnpm install` menjalankan skrip paket. Butuh `go`, `node`, `pnpm`, dan `git` yang sudah terpasang; installer tidak memasangnya. Karena `sudo` mengganti `PATH`, jalankan dengan `sudo --preserve-env=PATH` supaya `go` dan `pnpm` Anda terlihat. Bila unduhan rilis gagal dan skrip berada di checkout, installer menawarkan pembangunan yang sama. Diuji: pembangunan nyata sebagai pengguna biasa (binary 27 MB, versi terisi dari `git describe`) dan jalur fallback; **belum** diuji lewat `sudo` sungguhan.

Jika konfigurasi sudah ada, pemasang hanya memperbarui binary dan unit (jalur upgrade); akun tidak dibuat ulang.

### Sudah diuji (di mesin pengembangan, tanpa menyentuh instalasi live)
- `bash -n`, `--help`, dan `--dry-run` dengan semua opsi.
- Unit yang dihasilkan lolos `systemd-analyze verify`.
- Panggilan setup (`install/configure`, `login`, `dns_config`) terhadap instans sementara di namespace pengguna: akun terbentuk, port sesuai, kata sandi tersimpan hanya sebagai hash, status tanpa login 401.
- Unduhan dari server lokal: checksum benar lolos, `--sha256` salah ditolak, versi terisi (`v0.0.0-test`).
- Penolakan `json_escape` pada karakter kontrol.

### Belum diuji
- Pemasangan nyata sebagai root (pembuatan pengguna, `systemctl`, unit dengan pengerasan penuh).
- Unduhan dari GitHub (rilis belum ada).
- `--with-warp` (repo apt Cloudflare) dan `--set-system-dns` secara nyata.
- Distro selain Debian/Ubuntu, dan `shellcheck` (tidak terpasang; CI menjalankannya).
- Pengerasan systemd dengan fitur WARP: `ProtectSystem=strict` bisa mengganggu akses `warp-cli`. Jika WARP gagal tersambung dari layanan, longgarkan unit lebih dulu.

## Rilis (`release.sh`)
```bash
./release.sh v1.0.0
```
Membangun UI, menyematkannya, mengompilasi `linux/amd64` dan `linux/arm64` (tanpa CGO, versi disuntik), dan menulis `dist/`: arsip bernomor versi, arsip `sluice_linux_<arch>.tar.gz` (untuk "latest"), dan `SHA256SUMS`. Unggah semua berkas `dist/` ke rilis GitHub. Sudah diuji lokal dengan tag `v0.0.0-test`.

## Lisensi
Sluice adalah turunan AdGuard Home (GPL-3.0). Pertahankan `Adguardhome/LICENSE.txt` dan pemberitahuan hak cipta, dan publikasikan sumbernya bersama biner.

## Repositori
Folder `sluice/` adalah repositori git tersendiri (cabang `main`), tanpa riwayat upstream AdGuard Home. Riwayat klon upstream (4.611 commit, remote `AdguardTeam/Adguardhome`) disimpan utuh di `Adguardhome/.git.upstream/` dan tidak di-commit. Untuk memakainya lagi: `git --git-dir=Adguardhome/.git.upstream --work-tree=Adguardhome log`. `uBlock/`, `form-lab/`, dan folder mockup desain tidak ikut repositori.

## Windows

`release.sh` menghasilkan `sluice_<tag>_windows_<arch>.tar.gz` (isi: `AdGuardHome.exe`). Belum ada
pemasang otomatis. Memperbarui instalasi yang sudah ada: hentikan service `AdGuardHome`, cadangkan
`C:\\Program Files\\Sluice\\AdGuardHome.exe`, ganti dengan yang baru, jalankan lagi.
