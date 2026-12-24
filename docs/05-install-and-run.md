# 05 — Instalasi dan menjalankan Sluice (AdGuard Home + fitur baru)

Panduan ini menjelaskan cara membangun, memasang, dan menjalankan Sluice di Linux, Windows, macOS, dan server headless.

**Status pengujian (penting, baca dulu):**

| Platform | Status | Catatan |
|---|---|---|
| Linux (Ubuntu/Debian-based, x86-64) | **Diuji langsung** | Semua langkah di bagian Linux sudah dijalankan pada mesin pengembangan. |
| Server headless Linux (systemd) | Belum diuji | Unit systemd dan `setcap` ditulis dari dokumentasi, belum dijalankan. |
| Windows 10/11 | **Belum diuji** | Ikuti langkah dengan hati-hati dan laporkan jika ada yang berbeda. |
| macOS | **Belum diuji** | Sama seperti Windows. |
| Docker | Tidak didukung | Berkas Docker sudah dihapus dari repo. Pakai binary dan pemasang di [14-installer-and-release.md](14-installer-and-release.md). |

Jika kamu menguji di platform yang belum diuji, catat hasilnya di `docs/02-progress-log.md`.

---

## 1. Prasyarat

| Kebutuhan | Versi | Untuk apa | Cara cek |
|---|---|---|---|
| Git | apa saja | mengambil dan memperbarui repo | `git --version` |
| Go | **1.27.5** (sesuai `go.mod`) | membangun binary | `go version` |
| Node.js | **20 atau lebih baru** | membangun UI (opsional) | `node --version` |
| pnpm | 9 atau lebih baru | membangun UI (opsional) | `pnpm --version` |

Catatan Go: `go.mod` meminta Go 1.27.5. Jika kamu punya toolchain lebih lama, Go akan mengunduh toolchain yang diminta secara otomatis (`GOTOOLCHAIN=auto`, default). Kamu juga bisa memaksanya: `GOTOOLCHAIN=go1.27.5 go build ...`.

Struktur folder yang dipakai di panduan ini:

```
sluice/
├── Adguardhome/      # repo fork AdGuard Home (backend Go + fitur baru)
├── adguard-next/     # UI baru (SolidJS, pnpm)
└── docs/             # dokumen ini dan roadmap
```

Ganti path di perintah sesuai lokasi kamu.

---

## 2. Membangun backend (binary)

Dari folder `Adguardhome/`:

```bash
cd Adguardhome
go build -o AdGuardHome .
./AdGuardHome --version
```

Hasilnya satu file `AdGuardHome` (sekitar 38 MB). Tidak ada Docker yang dibutuhkan.

Di Windows (PowerShell), hasilnya `AdGuardHome.exe`:

```powershell
cd Adguardhome
go build -o AdGuardHome.exe .
.\AdGuardHome.exe --version
```

> Belum diuji di Windows. Perintah di atas mengikuti dokumentasi Go.

Binary ini sudah berisi API lengkap. Tanpa UI yang di-embed, halaman web akan kosong. Lanjut ke bagian 3 untuk menambahkan UI.

---

## 3. Membangun dan menyematkan UI (opsional, tetapi disarankan)

UI satu-satunya ada di `adguard-next/` (UI lama `client/` dan `client_v2/` sudah dihapus). Satu perintah membangun dan menyematkannya:

```bash
cd Adguardhome
make ui-build        # pnpm build di ../adguard-next, lalu make embed-ui
go build -o AdGuardHome .
```

Cara manual yang setara:

```bash
cd adguard-next && pnpm install && pnpm build   # hasil di apps/web/dist
cd ../Adguardhome
make embed-ui UI_DIST=$(realpath ../adguard-next/apps/web/dist)
```

Yang dilakukan `make embed-ui`:
- menghapus isi `build/` kecuali `gitkeep`,
- menyalin UI ke `build/static/` (ini folder yang dibaca binary),
- membuat `login.html` dan `install.html` dari `index.html` (SPA sendiri yang memilih layar install, sign-in, atau dashboard).

`build/` diabaikan git, jadi hasil ini tidak masuk commit.

> Windows dan macOS: `make` harus tersedia (di Windows gunakan Git Bash atau WSL). Atau salin manual: isi `apps/web/dist` ke `build/static/`, lalu buat salinan `index.html` menjadi `login.html` dan `install.html` di folder yang sama.

---

## 4. Konfigurasi dan mode operasi

Konfigurasi utama ada di `AdGuardHome.yaml` di folder kerja. Fitur baru diatur oleh blok `features`:

```yaml
features:
  mode: standard   # safe | standard | lab
```

| Mode | Fitur opsional |
|---|---|
| `safe` | Mati: live log, diagnostik upstream dan resolver, jadwal klien, ekspor dan snapshot (endpoint), analisis dampak, perbandingan statistik, anomali, profil. Snapshot tetap dibuat. |
| `standard` | Semua fitur aktif. Ini default jika blok tidak ada. |
| `lab` | Sama dengan `standard`. Disiapkan untuk fitur eksperimental. |

Nilai lain menolak startup dengan pesan error yang jelas.

Mode dibaca saat start. Setelah mengubah mode, restart binary.

---

## 5. Menjalankan untuk pertama kali

### 5.1 Flag penting

| Flag | Fungsi | Contoh |
|---|---|---|
| `-w, --work-dir` | Folder kerja (config, data, snapshot, riwayat) | `-w /var/lib/adguardhome` |
| `-c, --config` | File konfigurasi | `-c /etc/adguardhome/AdGuardHome.yaml` |
| `--web-addr` | Alamat web UI `host:port` | `--web-addr 0.0.0.0:3000` |
| `--no-check-update` | Jangan cek pembaruan | (selalu disarankan saat uji) |
| `--check-config` | Cek config lalu keluar | `--check-config -c /abs/path/AdGuardHome.yaml` |
| `-v, --verbose` | Log lebih detail | |
| `--version` | Tampilkan versi | |

**Aturan penting: gunakan path absolut untuk `-c` dan `-w`.** Jika `-c` relatif, binary bisa menganggap file tidak ada dan masuk ke mode first launch. Ini sudah diuji: `-c work/AdGuardHome.yaml` relatif gagal, sedangkan `-c /abs/path/...` berhasil dengan pesan `configuration file is ok`.

### 5.2 Port DNS 53 dan izin

Pada launch pertama, binary memeriksa apakah bisa membuka port istimewa (di bawah 1024), terutama DNS port 53. Jika tidak bisa, berhenti dengan pesan:

```
this is the first launch of adguard home; you must run it as administrator.
```

Ini hal yang paling sering membuat instalasi gagal. Pilih salah satu:

- **Jalankan sebagai administrator/root** (paling mudah, kurang aman untuk jangka panjang).
- **Berikan capability** (Linux): lihat bagian 6.1.
- **Ubah port DNS** ke port di atas 1024 (misalnya `5353`) saat instalasi lewat wizard atau API. Klien harus memakai port itu. Ini cara paling aman untuk uji coba tanpa root.

### 5.3 Menjalankan

Contoh Linux (sudah diuji):

```bash
mkdir -p /tmp/agh-data
./AdGuardHome -w /tmp/agh-data --web-addr 127.0.0.1:3000 --no-check-update
```

Lalu buka `http://127.0.0.1:3000/` di browser. Pada instalasi baru, halaman wizard muncul: buat akun admin, atur alamat web dan DNS, lalu selesai.

Jika port 53 belum bisa dibuka, pilih port DNS lain di wizard (misalnya `0.0.0.0:5353`). Ini sudah diuji dengan mengisi `dns.port: 5353`.

### 5.4 Instalasi lewat API (tanpa browser)

Alur ini sudah diuji. Ganti nilai sesuai kebutuhan:

```bash
curl -s -X POST http://127.0.0.1:3000/control/install/configure \
  -H 'Content-Type: application/json' \
  -d '{"web":{"ip":"127.0.0.1","port":3000},"dns":{"ip":"127.0.0.1","port":5353},"username":"admin","password":"GantiDenganPasswordKuat!"}'
```

Respons `200` artinya instalasi selesai. Setelah itu login lewat `POST /control/login`.

---

## 6. Platform

### 6.1 Linux (diuji)

**Cara cepat tanpa root** (memberi kemampuan bind port istimewa ke binary):

```bash
sudo setcap cap_net_bind_service=+ep ./AdGuardHome
getcap ./AdGuardHome          # harus menampilkan cap_net_bind_service+ep
./AdGuardHome -w /var/lib/adguardhome --web-addr 0.0.0.0:3000 --no-check-update
```

Catatan: `setcap` harus diulang setiap kali binary ditimpa (misalnya saat update).

**Cara lain, jalan sebagai root:** `sudo ./AdGuardHome -w ...`.

**Cek port yang sudah dipakai:** `sudo ss -lunp | grep ':53 '`. Di Ubuntu, `systemd-resolved` sering memakai port 53 di `127.0.0.53`. Matikan stub listener atau pakai port lain.

### 6.2 Server headless Linux dengan systemd (belum diuji)

1. Buat user dan folder:

   ```bash
   sudo useradd --system --home /var/lib/adguardhome --shell /usr/sbin/nologin adguardhome
   sudo mkdir -p /opt/adguardhome /var/lib/adguardhome
   sudo cp AdGuardHome /opt/adguardhome/
   sudo chown -R adguardhome:adguardhome /var/lib/adguardhome
   ```

2. Buat `/etc/systemd/system/adguardhome.service`:

   ```ini
   [Unit]
   Description=Sluice (AdGuard Home)
   After=network-online.target
   Wants=network-online.target

   [Service]
   User=adguardhome
   Group=adguardhome
   ExecStart=/opt/adguardhome/AdGuardHome -w /var/lib/adguardhome --web-addr 0.0.0.0:3000 --no-check-update
   AmbientCapabilities=CAP_NET_BIND_SERVICE
   CapabilityBoundingSet=CAP_NET_BIND_SERVICE
   Restart=on-failure

   [Install]
   WantedBy=multi-user.target
   ```

3. Aktifkan:

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now adguardhome
   systemctl status adguardhome
   journalctl -u adguardhome -n 50 --no-pager
   ```

Binary juga punya perintah servisnya sendiri (`-s install`, `start`, `stop`, `restart`, `reload`, `status`, `uninstall`). **Belum diuji di sini.** Jika kamu memakai fitur itu, periksa hasilnya dengan `-s status`.

### 6.3 Windows (belum diuji)

1. Buka PowerShell **sebagai Administrator** (klik kanan, Run as administrator). Port 53 membutuhkan ini.
2. Buat folder data dan jalankan:

   ```powershell
   New-Item -ItemType Directory -Force C:\agh-data | Out-Null
   .\AdGuardHome.exe -w C:\agh-data --web-addr 127.0.0.1:3000 --no-check-update
   ```

3. Buka `http://127.0.0.1:3000/` di browser.
4. Jika port 53 dipakai layanan lain, cek dengan:

   ```powershell
   netstat -ano | findstr :53
   ```

   Pilih port lain di wizard, misalnya `0.0.0.0:5353`, lalu atur klien ke port itu.
5. Untuk akses dari perangkat lain, izinkan port di Windows Defender Firewall (`Inbound rule` untuk TCP 3000 dan UDP/TCP 53 atau port DNS yang dipakai).

Catatan: Windows tidak punya `setcap`. Jika ingin berjalan tanpa Administrator, pakai port DNS di atas 1024 (bagian 5.2).

### 6.4 macOS (belum diuji)

1. Jalankan dengan `sudo` untuk port 53:

   ```bash
   sudo mkdir -p /var/lib/adguardhome
   sudo ./AdGuardHome -w /var/lib/adguardhome --web-addr 127.0.0.1:3000 --no-check-update
   ```

2. Buka `http://127.0.0.1:3000/`.
3. Cek port 53: `sudo lsof -iUDP:53 -iTCP:53`. Jika ada proses lain, pilih port lain di wizard.
4. Untuk berjalan otomatis saat login atau boot, buat `LaunchDaemon` (`/Library/LaunchDaemons/`) yang menjalankan perintah di atas. Belum diuji.

### 6.5 Docker

Sluice tidak lagi menyertakan berkas Docker. Pakai binary biasa seperti di bagian di atas.

---

## 7. Memverifikasi instalasi

Setelah server berjalan, jalankan smoke test dari `docs/tools/`:

```bash
chmod +x docs/tools/smoke-test.sh
ADGUARD_URL=http://127.0.0.1:3000 ADGUARD_USER=admin ADGUARD_PASS='GantiDenganPasswordKuat!' docs/tools/smoke-test.sh
```

Hasil yang diharapkan: `Hasil: 14 OK, 0 gagal`. Skrip ini hanya membaca dan menjalankan probe; tidak mengubah konfigurasi.

Cek DNS secara langsung (dengan port yang kamu pakai):

```bash
dig @127.0.0.1 -p 5353 example.org A +short
```

Untuk klien yang mengarah ke server, DNS harus menjawab. Jika `dig` tidak ada, pakai `nslookup example.org 127.0.0.1` di Windows.

---

## 8. Pemecahan masalah

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| `you must run it as administrator` | Port 53 tidak bisa dibuka | Lihat bagian 5.2 |
| Mode first launch padahal config sudah ada | `-c` relatif | Pakai path absolut |
| `yaml: mapping key "features" already defined` | Blok `features` ditulis dua kali | Hapus salah satu blok `features` lalu cek ulang dengan `--check-config` |
| Halaman web kosong | UI belum disematkan | Bagian 3 |
| Browser diarahkan ke `/login.html` lalu 404 | UI disematkan di folder yang salah | Pastikan ada `build/static/index.html` dan `login.html` |
| `unknown feature mode "..."` | Nilai `features.mode` salah | Pakai `safe`, `standard`, atau `lab` |
| Port sudah dipakai | Layanan lain (DNS sistem, proses AdGuard lama) | `ss -lunp` / `netstat -ano`, hentikan proses lain |
| Restart diperlukan setelah rollback | Sebagian besar config dibaca saat start | Restart binary (ini disengaja) |

Jika masalah tidak ada di tabel, jalankan dengan `-v` dan lihat log di stdout atau `-l /path/log.txt`.

---

## 9. Memperbarui

1. Hentikan layanan.
2. Ambil perubahan repo (`git pull` di `Adguardhome/`), bangun ulang binary dan UI (bagian 2 dan 3).
3. Jalankan dengan folder kerja yang sama. Config dan data tetap. Snapshot dibuat sebelum setiap perubahan config.
4. Jalankan `docs/tools/smoke-test.sh`.
5. Di Linux, jalankan ulang `setcap` jika binary ditimpa.

Jika ada yang tidak berjalan setelah update, rollback ke snapshot lewat UI (halaman Config) atau `POST /control/snapshots/rollback`, lalu restart.

---

## 10. Autostart di latar belakang (Linux, tanpa root setelah setup)

Ini cara yang sudah disiapkan di mesin pengembangan. Service berjalan sebagai user biasa, di port tanpa hak istimewa, dan aktif saat login atau boot (linger aktif).

**Lokasi:**
- Binary: `~/.local/share/sluice/bin/AdGuardHome`
- Data: `~/.local/share/sluice/data/`
- Log: `~/.local/share/sluice/logs/sluice.log`
- Unit: `~/.config/systemd/user/sluice.service`

**Setup pertama (wajib, sekali saja, butuh sudo):** instalasi baru memeriksa port DNS 53, dan itu butuh hak administrator. `setcap` **tidak cukup**: pemeriksaan membaca ambient capability, yang tidak diisi oleh `setcap` untuk proses biasa. Jadi jalankan wizard sekali sebagai root:

```bash
sudo ~/.local/share/sluice/bin/AdGuardHome -w ~/.local/share/sluice/data --web-addr 127.0.0.1:3000 --no-check-update
```

Buka `http://127.0.0.1:3000/`, buat akun admin, dan di langkah alamat DNS **pilih `127.0.0.1` dengan port `5353`** (bukan `0.0.0.0:53`). Setelah wizard selesai, hentikan proses (Ctrl+C), lalu kembalikan kepemilikan file ke user biasa:

```bash
sudo chown -R "$USER":"$USER" ~/.local/share/sluice/data
```

Setelah itu service berjalan sebagai user biasa, tanpa hak istimewa:

```bash
systemctl --user enable --now sluice.service
systemctl --user status sluice.service
journalctl --user -u sluice.service -n 50 --no-pager
```

> **Jangan membuat file config manual tanpa user.** Config tanpa user menolak API kontrol (403), tapi setup tetap harus lewat wizard.

Untuk berhenti atau menonaktifkan autostart:

```bash
systemctl --user disable --now sluice.service
```

### Catatan penting tentang port 53 dan VM

Di mesin pengembangan, ada VM libvirt bernama `linux2024` yang menjalankan ImmortalWRT (OpenWrt fork). VM ini aktif dan memakai alamat `192.168.1.2` dan `192.168.100.2` di bridge `virbr0`, kemungkinan sebagai router atau DNS LAN. **VM tidak dimatikan** karena bisa memutus jaringan rumah. Sluice tidak memakai port 53 di alamat itu: ia hanya mendengarkan `127.0.0.1:5353`.

Jika kamu ingin Sluice menjadi DNS LAN, langkah yang aman:
1. Tentukan dulu alamat dan port Sluice di jaringan (misalnya `192.168.1.10:53`).
2. Matikan DNS di OpenWrt VM (bukan VM-nya), atau arahkan DHCP ke Sluice.
3. Uji dari satu perangkat sebelum mengubah router.

Mematikan VM dengan `virsh shutdown linux2024` sebaiknya dilakukan sengaja, karena itu mengubah jaringan seluruh rumah.

---

## 11. Keamanan (ringkas)

- Web UI sebaiknya hanya di `127.0.0.1` atau LAN tepercaya. Jangan `0.0.0.0` di internet.
- Gunakan password admin yang kuat. Login gagal berulang dibatasi (429).
- Config tanpa user menolak API kontrol (403).
- Snapshot config dan riwayat disimpan dengan izin `0600`.
- Ekspor config menyembunyikan password dan private key TLS.
- Rollback snapshot tidak mengembalikan user atau private key TLS lama.
- Fitur tindakan (blokir, aturan, rollback, profil) butuh klik manusia. Tidak ada yang otomatis.

## 12. iBlock dan Privacy
Lihat [15-iblock-dan-privacy.md](15-iblock-dan-privacy.md).
