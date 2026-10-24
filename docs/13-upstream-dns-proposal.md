# 13 — Usulan perubahan `upstream_dns` (belum diterapkan)

Tanggal: 2026-10-24. Konfigurasi live: `~/.local/share/sluice/data/AdGuardHome.yaml`. **Tidak ada yang diubah.** Dokumen ini hanya usulan.

## Keadaan sekarang
| Kunci | Nilai |
|---|---|
| `upstream_dns` | `https://9.9.9.10/dns-query` dan DNSCrypt `sdns://…9.9.9.10:8443…` (dua-duanya Quad9) |
| `upstream_mode` | `load_balance` |
| `fallback_dns` | kosong |
| `bootstrap_dns` | `9.9.9.10`, `149.112.112.10`, `2620:fe::10`, `2620:fe::fe:10` (semua Quad9) |
| `upstream_timeout` / `fastest_timeout` | 10 s / 1 s |

## Bukti dari log (20.000 baris terakhir)
- 19.880 `exchange failed`. Hampir semuanya terjadi dalam dua rentang: sekitar 06:07–06:30 dan 12:39–12:43. Di luar itu 1–4 per menit.
- Rentang kedua sama dengan waktu boot mesin (`uptime -s`: 12:39:42). Layanan dimulai `After=network-online.target`, tapi rute ke `9.9.9.10` belum ada beberapa menit (`network is unreachable` sebanyak 19.834 kali). `CloudflareWARP` ada di mesin ini, jadi dugaan saya rute menunggu WARP siap. Ini dugaan, belum dibuktikan.
- Probe langsung ke `9.9.9.10` dan `dns10.quad9.net` menjawab HTTP 200 dalam 0,2–0,6 detik. Quad9 sehat; yang putus adalah jalur dari mesin ini.
- Sumber dnsproxy v0.86.0 (`proxy/exchange.go`): `load_balance` mencoba upstream lain secara berurutan bila satu gagal. Jadi failover antar upstream sudah ada. Masalahnya kedua upstream satu penyedia dan satu jalur, jadi gagal bersamaan.

## Yang bisa dan tidak bisa diperbaiki
- Jika **seluruh jaringan** tidak ada (rute ke internet hilang), tidak ada konfigurasi upstream yang membantu.
- Upstream dari penyedia lain membantu jika yang gagal hanya jalur ke Quad9, atau jika WARP mengubah rute ke satu tujuan saja.
- Untuk gagal saat boot, perbaikan yang tepat ada di ketergantungan layanan (menunggu WARP), bukan di upstream.

## Dua opsi

### Opsi A — `fallback_dns` (disarankan)
Upstream utama tidak berubah. `fallback_dns` dipakai **hanya** bila semua upstream utama gagal.
```yaml
dns:
  fallback_dns:
    - https://1.1.1.1/dns-query        # contoh; penyedia berbeda dari Quad9
```
- Privasi: kueri hanya sampai ke penyedia kedua saat utama gagal.
- Latensi normal tidak berubah.

### Opsi B — tambah upstream + `parallel` (yang Anda minta)
```yaml
dns:
  upstream_mode: parallel
  upstream_dns:
    - https://9.9.9.10/dns-query
    - https://1.1.1.1/dns-query        # contoh; pilih penyedia sendiri
```
(DNSCrypt Quad9 dilepas; ia memakai jalur UDP 8443 yang sama dengan sumber kegagalan.)
- Setiap kueri dikirim ke **semua** upstream, jawaban tercepat dipakai. Latensi biasanya turun.
- Biaya: dua penyedia melihat **semua** riwayat domain Anda, dan beban upstream dua kali lipat.
- Cache Sluice tetap dipakai, jadi kueri berulang tidak ikut dikirim.

Pilihan penyedia kedua adalah keputusan privasi Anda. `1.1.1.1` hanya contoh; WARP sudah memakai Cloudflare, jadi pilih penyedia lain bila ingin menyebar.

## Opsi tambahan, terpisah dari DNS
Tambahkan `After=` ke `sluice.service` agar menunggu layanan WARP (nama unit perlu dicek di mesin: `systemctl list-units | grep -i warp`). Ini memperbaiki lonjakan error saat boot tanpa mengirim kueri ke penyedia lain.

## Cara menerapkan (setelah Anda setuju)
1. Cadangkan: `cp AdGuardHome.yaml AdGuardHome.yaml.bak-upstream-$(date +%H%M%S)`.
2. Ubah lewat UI (DNS settings) atau edit YAML dengan layanan berhenti.
3. `sudo systemctl restart sluice`.
4. Verifikasi: halaman DNS menguji tiap upstream, lalu `grep -c 'exchange failed'` pada log selama beberapa menit.
5. Rollback: kembalikan file cadangan dan restart.

## Yang belum diverifikasi
- Penyebab rentang 06:07–06:30 (mesin menyala sebelum boot terakhir; log tidak cukup).
- Apakah WARP benar-benar penyebab rute hilang saat boot.

## Koreksi (2026-10-24, setelah diperiksa di mesin)
- Unit yang berjalan adalah **`sluice-dns.service`** (sistem, `/etc/systemd/system/`), bukan `sluice.service`. Unit pengguna `sluice.service` ada tapi `disabled` dan tidak aktif. Drop-in `sluice-dns.service.d/warp.conf` sengaja menyalakan WARP **setelah** Sluice start (`warp-up`) dan mematikannya saat stop.
- `warp-svc.service` sudah aktif lebih awal (12:39:53 pada boot terakhir), jadi `After=warp-svc.service` tidak mengubah urutan. Usulan itu **tidak diterapkan**.
- Log `warp-svc` saat boot: `Failed to resolve API endpoint IP using DNS error=NoConnections`. WARP butuh DNS untuk menyambung, sementara Sluice butuh rute WARP ke `9.9.9.10`. Kemungkinan ada ketergantungan melingkar. Ini hipotesis, belum terbukti.
- **Diterapkan:** `ipv6.ignore-auto-dns yes` dan `ipv6.dns ::1` pada "Wired connection 8", lalu `nmcli device reapply`. `/etc/resolv.conf` kini hanya `127.0.0.1` dan `::1`. Cadangan lama: scratchpad `resolv.conf.before`.
- Membatalkan: `nmcli con mod "Wired connection 8" ipv6.ignore-auto-dns no ipv6.dns "" && nmcli device reapply enx0e851cc7b7e2`.
