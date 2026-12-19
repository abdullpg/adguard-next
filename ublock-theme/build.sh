#!/usr/bin/env bash
# Membuat uBlock Origin bertema Sluice dari rilis resmi, untuk ditanam ke binary.
# uBlock Origin berlisensi GPLv3; LICENSE.txt ikut di dalam arsip.
set -euo pipefail
VERSION=1.77.4
SHA256=fe5c6ed9c6edfaf0dce1cff875b2629f647be40b8ac571c1a5f8fece8d22e5c4
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=$ROOT/Adguardhome/internal/home/iblock.zip
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

curl -sSfL -o "$TMP/u.zip" "https://github.com/gorhill/uBlock/releases/download/$VERSION/uBlock0_$VERSION.chromium.zip"
echo "$SHA256  $TMP/u.zip" | sha256sum -c --quiet
unzip -q "$TMP/u.zip" -d "$TMP"
X=$TMP/uBlock0.chromium
cat "$ROOT/ublock-theme/m3.css" >>"$X/css/themes/default.css"
mkdir -p "$X/css/fonts"
cp "$ROOT/adguard-next/packages/ui/src/tokens/fonts/roboto-flex-latin.woff2" "$X/css/fonts/"
# Nama, deskripsi, dan ikon iBlock. Kredit pembuat asli tetap ada (GPLv3).
python3 -I - "$X" <<'PY'
import json, pathlib, sys
x = pathlib.Path(sys.argv[1])
m = json.loads((x / "manifest.json").read_text())
m["name"] = m["short_name"] = "iBlock"
m["description"] = "iBlock for Sluice. Based on uBlock Origin by Raymond Hill, GPLv3."
m["browser_action"]["default_title"] = "iBlock"
(x / "manifest.json").write_text(json.dumps(m, indent=2))
for lang in ("en", "id"):
    p = x / "_locales" / lang / "messages.json"
    p.write_text(p.read_text().replace("uBlock Origin", "iBlock").replace("uBlock\u2080", "iBlock"))
page = x / "background.html"
html = page.read_text()
assert "</body>" in html
page.write_text(html.replace("</body>", '<script src="js/sluice-report.js"></script>\n</body>'))
PY
cp "$ROOT/ublock-theme/sluice-report.js" "$ROOT/ublock-theme/sluice.js" "$X/js/"
cp "$ROOT/ublock-theme/sluice.css" "$X/css/"
cp "$ROOT/ublock-theme/sluice.html" "$X/"
cat "$ROOT/ublock-theme/popup.css" >>"$X/css/popup-fenix.css"
python3 -I - "$X/popup-fenix.html" <<'PY'
import pathlib, sys
p = pathlib.Path(sys.argv[1])
html = p.read_text()
mark = '<div id="basicStats"'
assert html.count(mark) == 1
p.write_text(html.replace(mark, '<a class="sluice-link" href="sluice.html" target="_blank">Sluice settings and statistics</a>\n    ' + mark))
PY
for f in "$X"/img/icon_{16,32,64,128}{,-off,-loading}.png; do
  [[ -f $f ]] || continue
  size=$(basename "$f" .png); size=${size#icon_}; size=${size%%-*}
  color='#2456a6'; [[ $f == *-off.png ]] && color='#6b7078'; [[ $f == *-loading.png ]] && color='#8aa4cc'
  magick -size 128x128 xc:none -fill "$color" -draw "path 'M64,6 L114,24 L114,62 C114,92 92,112 64,122 C36,112 14,92 14,62 L14,24 Z'" \
    -fill white -draw 'circle 64,40 64,50' -draw 'roundrectangle 54,56 74,94 8,8' -resize "${size}x${size}" "$f"
done
rm -f "$OUT"
(cd "$X" && zip -qr "$OUT" .)
echo "$OUT"
