# Sluice

A private DNS platform built on [AdGuard Home](https://github.com/AdguardTeam/AdGuardHome) (GPL-3.0), with a new web console. Server code is merged up to AdGuard Home v1.0.3; iBlock is based on uBlock Origin 1.78.2.

| Directory | What it is |
|---|---|
| `Adguardhome/` | The Go server: DNS engine, filtering, query log, and the `/control` API |
| `adguard-next/` | The web console (SolidJS + Vite + pnpm); the only UI |
| `ublock-theme/` | Sumber iBlock: skrip tambahan dan `build.sh` |
| `docs/` | Notes, audits, and guides (start at `docs/README.md`) |
| `install.sh`, `release.sh` | Installer and release builder (`docs/14-installer-and-release.md`) |

## Tambahan Sluice
- iBlock (ekstensi Brave/Chromium), halaman Privacy, Snowflake, integrasi WARP: `docs/15-iblock-dan-privacy.md`.
- Trafik per aplikasi dan domain (Windows), izinkan sementara, uji daftar filter, laporan privasi, wizard sertifikat: `docs/16-traffic.md`.
- Riwayat perubahan: `CHANGELOG.md`.

## Install
```sh
sudo ./install.sh --admin-user alice
```
The installer needs root. See `./install.sh --help` and `docs/14-installer-and-release.md`.

## Build
```sh
cd Adguardhome
make ui-build      # builds ../adguard-next and embeds it
go build -o AdGuardHome .
```

Without `make` (for example on Windows):

```sh
cd adguard-next && pnpm install && pnpm build && cd ../Adguardhome
cp -r ../adguard-next/apps/web/dist/. build/static/
cp build/static/index.html build/static/login.html
cp build/static/index.html build/static/install.html
go build -o AdGuardHome.exe .
```

## License
GPL-3.0, inherited from AdGuard Home. See `LICENSE`.
