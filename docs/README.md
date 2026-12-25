# Sluice docs

Dokumentasi untuk proyek Sluice: fork AdGuard Home menuju platform DNS pribadi.

**Aturan:** setiap pertemuan, temuan, keputusan, dan perubahan wajib dicatat di [02-progress-log.md](02-progress-log.md), sekecil apa pun.

| Dokumen | Isi |
|---|---|
| [00-repo-audit.md](00-repo-audit.md) | Audit repo (Phase 0), matriks kelayakan fitur, arsitektur, dan risiko |
| [01-roadmap.md](01-roadmap.md) | Roadmap M1–M14 per fase, kriteria selesai, dan ketergantungan |
| [02-progress-log.md](02-progress-log.md) | Log progres harian: temuan, keputusan, perubahan, verifikasi |
| [03-risk-register.md](03-risk-register.md) | Daftar risiko, dampak, kemungkinan, mitigasi, dan status |
| [04-operating-modes.md](04-operating-modes.md) | Mode operasi `safe`, `standard`, `lab`, dan cara menambah fitur |
| [05-install-and-run.md](05-install-and-run.md) | Cara membangun, memasang, dan menjalankan di Linux, Windows, macOS, dan server (dengan status pengujian per platform) |
| [06-tutorial-first-steps.md](06-tutorial-first-steps.md) | Tutorial langkah demi langkah: query log, jadwal, diagnostik, insights, config, profil |
| [08-setup-from-scratch.md](08-setup-from-scratch.md) | Setup dari nol sampai siap pakai: prasyarat, binary, service, DNS sistem, TLS, DNSCrypt, Brave, WireGuard, verifikasi, keamanan, dan rollback |
| [07-ublock-integration-audit.md](07-ublock-integration-audit.md) | Audit integrasi uBlock Origin dengan Sluice: fakta kode, arah integrasi, risiko (R1–R9), dan blocker token |
| [12-ui-redesign-direction.md](12-ui-redesign-direction.md) | Arah rombak UI: Material 3 + Fluent 2 + observabilitas, temuan, dan ide |
| [13-upstream-dns-proposal.md](13-upstream-dns-proposal.md) | Usulan `upstream_dns`, bukti dari log, dan koreksi unit systemd |
| [14-installer-and-release.md](14-installer-and-release.md) | Pemasang `install.sh`, rilis `release.sh`, apa yang sudah dan belum diuji |
| [15-iblock-dan-privacy.md](15-iblock-dan-privacy.md) | Ekstensi iBlock, halaman Privacy, Snowflake, kunci DNS, dan API tambahan |
| [16-traffic.md](16-traffic.md) | Trafik per aplikasi dan domain, izinkan sementara, uji daftar filter, laporan privasi, sertifikat |
| [09-ui-ux-audit.md](09-ui-ux-audit.md), [10-engine-roadmap.md](10-engine-roadmap.md), [11-master-spec-gap-audit.md](11-master-spec-gap-audit.md) | Audit UI/UX, roadmap mesin, dan celah terhadap spesifikasi |
| [tools/smoke-test.sh](tools/smoke-test.sh) | Skrip uji cepat untuk semua endpoint utama (aman, hanya membaca) |

Repo yang diaudit: `/mnt/second-brain-projects/sluice/Adguardhome` (branch kerja `feat/querylog-live-sse`, dari `master` `v1.0.0-b.1-17-gb13042b0`).
