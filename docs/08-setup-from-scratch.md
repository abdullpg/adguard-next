# 08. Setup dari nol sampai siap pakai

Panduan ini menjelaskan cara menyiapkan Sluice di PC Linux dari awal, dengan DoH, DoT, DoQ, DNSCrypt, dan IPv6 loopback, serta WireGuard yang siap dipindah ke VPS.
Semua perintah sudah diuji di Ubuntu 24.04 (noble) pada PC ini. Bagian yang butuh sudo ditandai jelas, dan kamu yang menjalankannya.

> Dokumen ini tidak menyimpan kata sandi, kunci privat, atau isi sertifikat. Semua itu tetap di file lokal dengan izin terbatas.

---

## 0. Yang akan dicapai

| Komponen | Keadaan akhir | Catatan |
|---|---|---|
| Sluice (DNS + UI) | Berjalan sebagai service systemd, otomatis saat boot | UI di `http://127.0.0.1:3000` |
| Plain DNS | `127.0.0.1:53` dan `[::1]:53` | Hanya loopback, bukan LAN |
| DoH | `https://127.0.0.1/dns-query` | Butuh CA lokal di browser |
| DoT | `127.0.0.1:853` (TCP) | Sertifikat yang sama dengan DoH |
| DoQ | `127.0.0.1:853` (UDP) | Sertifikat yang sama dengan DoH |
| DNSCrypt listener | `127.0.0.1:5443` dan `[::1]:5443` | Stamp ada di `~/.local/share/sluice/dnscrypt/stamp.txt` |
| Upstream | DoH `9.9.9.10` dan DNSCrypt Quad9, dibagi beban | Tidak ada lookup nama host ke bootstrap |
| DNS sistem | `resolv.conf` = `127.0.0.1` dan `::1` | Dikunci lewat NetworkManager |
| WARP (jalur utama) | Terhubung, mode `tunnel_only`, otomatis saat Sluice nyala | DNS tetap lewat Sluice |
| WireGuard (cadangan) | Kunci lokal ada, `wg0.conf` belum | Tidak dipakai saat ini |

---

## 1. Prasyarat

Pasang paket berikut dengan sudo (kamu yang menjalankan):

```bash
sudo apt install -y dnsutils libnss3-tools wireguard-tools openssl python3 python3-cryptography
```

Untuk membangun binary dibutuhkan Go `1.27.2` dan Node.js dengan pnpm:

```bash
go version
pnpm --version
```

Jika `go` belum ada, Go yang dipakai proyek ini adalah `go1.27.2` (lihat `go.mod`).

---

## 2. Membangun binary

Dari folder repo `Adguardhome`:

```bash
cd /mnt/second-brain-projects/sluice/adguard-next
pnpm install
pnpm -r build

cd /mnt/second-brain-projects/sluice/Adguardhome
make embed-ui UI_DIST=/mnt/second-brain-projects/sluice/adguard-next/apps/web/dist
GOTOOLCHAIN=go1.27.2 go build -o ~/.local/share/sluice/bin/AdGuardHome .
```

Untuk menjaga versi lama, selalu backup dulu sebelum menimpa binary:

```bash
cp ~/.local/share/sluice/bin/AdGuardHome ~/.local/share/sluice/bin/AdGuardHome.bak-$(date +%H%M%S)
```

---

## 3. Folder dan konfigurasi awal

```bash
mkdir -p ~/.local/share/sluice/{bin,data,logs,tls,dnscrypt,wireguard}
chmod 700 ~/.local/share/sluice/wireguard
```

Jalankan Sluice sekali secara manual untuk membuat konfigurasi awal dan wizard:

```bash
~/.local/share/sluice/bin/AdGuardHome -w ~/.local/share/sluice/data --web-addr 127.0.0.1:3000 --no-check-update
```

Buka `http://127.0.0.1:3000`, selesaikan wizard, dan buat akun admin. Hentikan proses dengan `Ctrl+C` setelah wizard selesai.

> Akun admin hanya ada di file konfigurasi di `data/`. Simpan kata sandinya di pengelola kata sandi.

---

## 4. Service systemd (autostart)

Unit systemd sudah disiapkan di `~/.local/share/sluice/sluice-system.service`. Pasang dengan sudo:

```bash
sudo cp ~/.local/share/sluice/sluice-system.service /etc/systemd/system/sluice-dns.service
sudo systemctl daemon-reload
sudo systemctl enable --now sluice-dns.service
```

Unit ini berjalan sebagai user kamu, bukan root. Kemampuan membuka port di bawah 1024 diberikan lewat `AmbientCapabilities=CAP_NET_BIND_SERVICE`.

Cek:

```bash
systemctl is-active sluice-dns.service
systemctl is-enabled sluice-dns.service
```

---

## 5. DNS sistem lewat Sluice

NetworkManager tidak boleh menimpa DNS dari router atau DHCP. Dua pengaturan dipakai:

1. Override supaya NetworkManager tidak memakai `systemd-resolved` (sudo):

```bash
sudo tee /etc/NetworkManager/conf.d/99-dns-default.conf >/dev/null <<'CONF'
[main]
dns=default
CONF
```

2. Koneksi aktif memakai Sluice dan mengabaikan DNS otomatis untuk IPv4 maupun IPv6 (tidak butuh sudo). Ganti nama koneksi dengan hasil `nmcli connection show --active`:

```bash
C="Wired connection 5"
nmcli connection modify "$C" ipv4.dns 127.0.0.1 ipv4.ignore-auto-dns yes
nmcli connection modify "$C" ipv6.dns ::1 ipv6.ignore-auto-dns yes
nmcli device reapply "$(nmcli -g GENERAL.DEVICES connection show "$C")"
```

Cek `/etc/resolv.conf`:

```bash
grep nameserver /etc/resolv.conf
```

Hasil yang benar: `nameserver 127.0.0.1` dan `nameserver ::1`.

---

## 6. Sertifikat lokal untuk DoH, DoT, dan DoQ

Membuat CA lokal dan sertifikat untuk `127.0.0.1`:

```bash
cd ~/.local/share/sluice/tls
openssl req -x509 -newkey rsa:2048 -nodes -days 397 -keyout ca.key -out ca.crt \
  -subj "/CN=Sluice Local CA" -addext "basicConstraints=critical,CA:TRUE" \
  -addext "keyUsage=critical,keyCertSign,cRLSign"
openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj "/CN=127.0.0.1"
printf "subjectAltName=IP:127.0.0.1,DNS:localhost\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\n" > server.ext
openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial -out server.crt -days 397 -extfile server.ext
chmod 600 ca.key server.key
```

Pasang CA ke NSS, yang dipakai Brave dan Chromium di Linux:

```bash
mkdir -p ~/.pki/nssdb
[ -f ~/.pki/nssdb/cert9.db ] || certutil -N -d sql:$HOME/.pki/nssdb --empty-password
certutil -A -d sql:$HOME/.pki/nssdb -n "Sluice Local CA" -t "C,," -i ~/.local/share/sluice/tls/ca.crt
```

Sertifikat berlaku sekitar satu tahun. Catat tanggal kedaluwarsanya dan buat ulang sebelum habis.

---

## 7. Mengaktifkan HTTPS, DoT, DoQ, dan DNSCrypt

Ubah blok `tls` di `~/.local/share/sluice/data/AdGuardHome.yaml`, lalu restart service. Nilai yang dipakai:

```yaml
tls:
  enabled: true
  server_name: "127.0.0.1"
  port_https: 443
  port_dns_over_tls: 853
  port_dns_over_quic: 853
  port_dnscrypt: 5443
  dnscrypt_config_file: /home/<user>/.local/share/sluice/dnscrypt/server.yaml
  certificate_path: /home/<user>/.local/share/sluice/tls/server.crt
  private_key_path: /home/<user>/.local/share/sluice/tls/server.key
```

Ganti `<user>` dengan nama user kamu. Edit file konfigurasi hanya saat service berhenti atau sesudah backup:

```bash
cp ~/.local/share/sluice/data/AdGuardHome.yaml ~/.local/share/sluice/data/AdGuardHome.yaml.bak-$(date +%H%M%S)
```

Membuat konfigurasi DNSCrypt dan stamp-nya dilakukan dengan `GenerateResolverConfig` dari pustaka `github.com/AdguardTeam/dnscrypt` (dibahas di [07-ublock-integration-audit.md](07-ublock-integration-audit.md) dan log progres). File `server.yaml` berisi kunci privat, izinnya harus `0600`.

---

## 8. Upstream terenkripsi

Di `dns.upstream_dns`, pakai DoH lewat alamat IP dan stamp DNSCrypt:

```yaml
dns:
  upstream_dns:
    - https://9.9.9.10/dns-query
    - sdns://<stamp DNSCrypt Quad9>
  upstream_mode: load_balance
  enable_dnssec: true
  bind_hosts:
    - 127.0.0.1
    - ::1
```

Dengan alamat IP, Sluice tidak perlu me-resolve `dns10.quad9.net` lewat bootstrap biasa, sehingga tidak ada nama host yang bisa dilihat ISP.

Setelah mengubah YAML, restart:

```bash
sudo systemctl restart sluice-dns.service
```

---

## 9. Browser: Brave

Brave punya DNS sendiri, jadi harus diarahkan ke Sluice secara eksplisit:

1. Buka `brave://settings/security`.
2. Pada **Use secure DNS**, pilih **Custom**.
3. Isi `https://127.0.0.1/dns-query`.
4. Restart Brave sekali.

Jika Brave menolak sertifikat, pastikan CA ada di NSS (bagian 6) dan Brave sudah direstart.

---

## 10. WARP (jalur utama) dan auto-start

WARP dipakai sebagai jalur keluar. Mode `tunnel_only` membuat tunnel untuk semua lalu lintas, tanpa mengambil alih DNS, jadi DNS tetap ke Sluice.

Yang dicek dan dipilih otomatis oleh skrip:
- versi `warp-cli` dibaca dari `warp-cli --version`,
- daftar mode diambil dari `warp-cli mode --help`, lalu dipilih `tunnel_only` kalau ada, atau `warp` sebagai cadangan.

Perintah utama, dari folder `docs/tools`:

```bash
/mnt/second-brain-projects/sluice/docs/tools/sluice-setup.sh warp-status
/mnt/second-brain-projects/sluice/docs/tools/sluice-setup.sh warp-up
/mnt/second-brain-projects/sluice/docs/tools/sluice-setup.sh warp-down
```

`warp-up` hanya mengubah mode dan menghubungkan WARP. Kalau `warp=on` tidak terverifikasi, WARP dimatikan lagi dan DNS tidak diubah.

**Auto-start saat Sluice nyala.** Skrip menulis drop-in systemd, lalu kamu pasang sendiri dengan sudo:

```bash
/mnt/second-brain-projects/sluice/docs/tools/sluice-setup.sh warp-unit
sudo install -D -m 644 ~/.local/share/sluice/systemd/warp.conf /etc/systemd/system/sluice-dns.service.d/warp.conf
sudo systemctl daemon-reload
sudo systemctl restart sluice-dns.service
```

Setelah service start, WARP diaktifkan 5 detik kemudian. Saat service berhenti, WARP dimatikan. Kegagalan WARP tidak menghentikan Sluice.

**Catatan akun.** WARP harus sudah terdaftar di `warp-cli`. Kalau belum, `warp-up` akan memberi pesan dan kamu perlu menjalankan `warp-cli registration new` sendiri.

### WireGuard (cadangan, tidak aktif)

Kunci WireGuard lokal sudah dibuat, dan `wireguard-tools` terpasang. Jalur ini tidak dipakai selama WARP aktif, karena keduanya mengambil rute default. Kalau nanti kamu punya VPS dan mau pindah, pakai:

```bash
/mnt/second-brain-projects/sluice/docs/tools/sluice-setup.sh wg-conf <endpoint> <pubkey server>
```

Jangan jalankan `wg-quick up` bersamaan dengan WARP.

## 11. Verifikasi

```bash
/mnt/second-brain-projects/sluice/docs/tools/sluice-setup.sh doctor
```

Hasil yang diharapkan:
- `sluice: aktif` dan `autostart: aktif`
- semua listener terlihat: 53, `[::1]:53`, 443, 853, 5443
- `query example.com lewat Sluice: ok`
- `query doubleclick.net lewat Sluice: 0.0.0.0`

Tes DoH:

```bash
curl -sS -o /dev/null -w "HTTP %{http_code}\n" --cacert ~/.local/share/sluice/tls/ca.crt \
  -H "accept: application/dns-message" \
  "https://127.0.0.1/dns-query?dns=AAABAAABAAAAAAAAB2V4YW1wbGUDY29tAAABAAE"
```

Hasil yang benar: `HTTP 200`.

---

## 12. Keamanan

- **Jangan bagikan** isi `private.key`, `ca.key`, `server.key`, atau `server.yaml`.
- Kunci publik boleh dibagikan ke server VPS.
- **Sluice hanya mendengarkan loopback.** Port di alamat LAN (`192.168.x.x:53`) yang kadang terlihat berasal dari dnsmasq libvirt, bukan Sluice.
- Semua file konfigurasi dan kunci memakai izin terbatas. Periksa dengan `ls -l`.
- Setiap perubahan konfigurasi dibackup dulu dengan nama `*.bak-<waktu>`.
- Sertifikat lokal hanya dipercaya di mesin ini. Jangan pasang CA ini di perangkat lain.

---

## 13. Rollback

Kalau ada yang rusak, kembalikan backup konfigurasi, lalu restart:

```bash
cp ~/.local/share/sluice/data/AdGuardHome.yaml.bak-<waktu> ~/.local/share/sluice/data/AdGuardHome.yaml
sudo systemctl restart sluice-dns.service
```

Untuk binary:

```bash
cp ~/.local/share/sluice/bin/AdGuardHome.bak-<waktu> ~/.local/share/sluice/bin/AdGuardHome
sudo systemctl restart sluice-dns.service
```

Untuk DNS sistem, kembalikan koneksi ke DNS otomatis:

```bash
nmcli connection modify "<nama koneksi>" ipv4.ignore-auto-dns no ipv6.ignore-auto-dns no ipv4.dns "" ipv6.dns ""
nmcli device reapply <device>
```

Untuk mengulang dari nol, hentikan service lalu hapus `~/.local/share/sluice/data`. Ini menghapus akun admin dan semua pengaturan, jadi buat backup dulu.

---

## 14. Status saat ini

| Item | Status |
|---|---|
| Binary dan UI terbaru | Siap |
| Service dan autostart | Siap |
| DNS sistem lewat Sluice dan IPv6 terkunci | Siap |
| DoH | Siap, diuji (200) |
| DoT dan DoQ | Listener aktif, belum diuji dari klien |
| DNSCrypt listener | Siap, diuji dengan klien dnscrypt-proxy |
| DNSCrypt upstream | Dipakai (4 dari 300 query terakhir) |
| Brave ke DoH Sluice | Perlu kamu atur sendiri |
| WARP | Terhubung, mode tunnel_only, auto-start disiapkan |
| WireGuard (cadangan) | Kunci siap, tidak aktif |
| Full tunnel | Aktif lewat WARP (tunnel_only) |

---

## 15. Ide berikutnya

Yang bisa dikerjakan, diurutkan dari yang paling berguna:

1. **Tes DoT dan DoQ dari klien** supaya statusnya jelas di tabel di atas.
2. **Kedaluwarsa sertifikat**: skrip yang memberi peringatan 30 hari sebelum sertifikat habis.
3. **Pemeriksaan kebocoran otomatis**: skrip yang memeriksa DNS yang dilihat internet lewat resolver uji dan melaporkan kalau bukan dari Sluice.
4. **QR code stamp DNSCrypt** di halaman Encryption, supaya HP bisa menambah resolver dengan cepat (HP tetap butuh domain untuk DoT).
5. **Mode sementara** di UI: jeda Sluice per perangkat selama 30 menit, dengan tombol kembali otomatis.
6. **Skrip `vps-switch`**: memindahkan WireGuard dari satu server ke server lain dengan satu perintah.

Ide 1 sampai 3 tidak butuh perubahan besar. Ide 4 dan 5 perlu perubahan di UI dan backend.
