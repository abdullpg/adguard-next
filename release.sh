#!/usr/bin/env bash
# Build release archives for Linux and Windows (amd64, arm64) into ./dist.
#   ./release.sh v1.0.0
# Output: dist/sluice_<tag>_<os>_<arch>.tar.gz, dist/sluice_linux_<arch>.tar.gz and dist/SHA256SUMS
# Upload every file in dist/ to the GitHub release; install.sh downloads them.
set -Eeuo pipefail

TAG="${1:?usage: release.sh TAG (for example v1.0.0)}"
ROOT="$(cd "$(dirname "$0")" && pwd)"
OUT="$ROOT/dist"
PKG="github.com/AdguardTeam/AdGuardHome/internal/version"
COMMIT_TIME="$(git -C "$ROOT" log -1 --format=%ct 2>/dev/null || date +%s)"

rm -rf "$OUT"
mkdir -p "$OUT"

echo "==> building the web UI"
make -C "$ROOT/Adguardhome" ui-deps ui-build

for arch in amd64 arm64; do
  echo "==> building linux/$arch"
  work="$(mktemp -d)"
  (
    cd "$ROOT/Adguardhome"
    CGO_ENABLED=0 GOOS=linux GOARCH="$arch" go build -trimpath \
      -ldflags "-s -w -X ${PKG}.version=${TAG} -X ${PKG}.channel=release -X ${PKG}.committime=${COMMIT_TIME}" \
      -o "$work/sluice" .
  )
  tar -C "$work" -czf "$OUT/sluice_${TAG}_linux_${arch}.tar.gz" sluice
  cp "$OUT/sluice_${TAG}_linux_${arch}.tar.gz" "$OUT/sluice_linux_${arch}.tar.gz"
  rm -rf "$work"
done

for arch in amd64 arm64; do
  echo "==> building windows/$arch"
  work="$(mktemp -d)"
  (
    cd "$ROOT/Adguardhome"
    CGO_ENABLED=0 GOOS=windows GOARCH="$arch" go build -trimpath \
      -ldflags "-s -w -X ${PKG}.version=${TAG} -X ${PKG}.channel=release -X ${PKG}.committime=${COMMIT_TIME}" \
      -o "$work/AdGuardHome.exe" .
  )
  tar -C "$work" -czf "$OUT/sluice_${TAG}_windows_${arch}.tar.gz" AdGuardHome.exe
  rm -rf "$work"
done

(cd "$OUT" && sha256sum ./*.tar.gz | sed 's#\./##' >SHA256SUMS)
echo "==> done"
cat "$OUT/SHA256SUMS"
