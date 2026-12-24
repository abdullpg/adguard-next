#!/usr/bin/env bash
# Membuat uBlock Origin bertema Sluice dari rilis resmi, untuk ditanam ke binary.
# uBlock Origin berlisensi GPLv3; LICENSE.txt ikut di dalam arsip.
set -euo pipefail
VERSION=1.78.2
# Versi iBlock sendiri; VERSION di atas adalah rilis uBlock yang dipakai.
IBLOCK_VERSION=1.4.0
# DuckDuckGo autoconsent (MPL-2.0): penolak banner cookie.
CONSENT_VERSION=19.4.0
CONSENT_SHA256=fa721331b4af24c296bf0fdb089540e09a2664507b6d2982149dd680aaa1e079
SHA256=2473a5c2dea1258df5e509a0ae952d605c970ceaa22170e9e6e3e01fd97a8863
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=$ROOT/Adguardhome/internal/home/iblock.zip
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

curl -sSfL -o "$TMP/u.zip" "https://github.com/gorhill/uBlock/releases/download/$VERSION/uBlock0_$VERSION.chromium.zip"
echo "$SHA256  $TMP/u.zip" | sha256sum -c --quiet
unzip -q "$TMP/u.zip" -d "$TMP"
X=$TMP/uBlock0.chromium
curl -sSfL -o "$TMP/consent.tgz" "https://registry.npmjs.org/@duckduckgo/autoconsent/-/autoconsent-$CONSENT_VERSION.tgz"
echo "$CONSENT_SHA256  $TMP/consent.tgz" | sha256sum -c --quiet
tar -xzf "$TMP/consent.tgz" -C "$TMP" package/dist/addon-firefox/content.bundle.js package/rules/compact-rules.json package/LICENSE
cp "$TMP/package/dist/addon-firefox/content.bundle.js" "$X/js/autoconsent.js"
cp "$TMP/package/rules/compact-rules.json" "$X/assets/autoconsent.json"
cp "$TMP/package/LICENSE" "$X/LICENSE-autoconsent.txt"
# Cegah situs melihat alamat lokal lewat WebRTC sejak pasang pertama.
grep -q 'webrtcIPAddressHidden: false' "$X/js/background.js"
sed -i 's/webrtcIPAddressHidden: false/webrtcIPAddressHidden: true/' "$X/js/background.js"
# Setting Sluice menjadi satu tab di dashboard lengkap, bukan halaman terpisah.
python3 -I - "$X/dashboard.html" <<'PY'
import pathlib, sys
p = pathlib.Path(sys.argv[1])
html = p.read_text()
mark = '<button class="tabButton" type="button" data-pane="3p-filters.html"'
assert html.count(mark) == 1
p.write_text(html.replace(mark, '<button class="tabButton" type="button" data-pane="sluice.html" tabindex="0">Sluice</button><!--\n     --><button class="tabButton" type="button" data-pane="sluice-test.html" tabindex="0">Leak test</button><!--\n     -->' + mark))
PY
cat "$ROOT/ublock-theme/m3.css" >>"$X/css/themes/default.css"
mkdir -p "$X/css/fonts"
cp "$ROOT/adguard-next/packages/ui/src/tokens/fonts/roboto-flex-latin.woff2" "$X/css/fonts/"
# Nama, deskripsi, dan ikon iBlock. Kredit pembuat asli tetap ada (GPLv3).
python3 -I - "$X" "$IBLOCK_VERSION" "$VERSION" <<'PY'
import json, pathlib, sys
x = pathlib.Path(sys.argv[1])
m = json.loads((x / "manifest.json").read_text())
m["name"] = m["short_name"] = "iBlock"
m["version"] = sys.argv[2]
# Jangan pakai version_name: uBlock membacanya sebagai versi dan semua daftar lepas.
m["description"] = f"iBlock for Sluice. Based on uBlock Origin {sys.argv[3]} by Raymond Hill, GPLv3."
m["browser_action"]["default_title"] = "iBlock"
m["browser_action"]["default_popup"] = "sluice-popup.html"
m["content_scripts"].append({
    "matches": ["http://*/*", "https://*/*"], "js": ["/js/autoconsent.js"],
    "run_at": "document_start", "all_frames": True,
})
m["content_scripts"].append({
    "matches": ["http://*/*", "https://*/*"], "js": ["/js/sluice-fp.js", "/js/sluice-fp-gate.js", "/js/sluice-watch.js"],
    "run_at": "document_start", "all_frames": True, "match_about_blank": True,
})
m["content_scripts"].append({
    "matches": ["http://*/*", "https://*/*"], "js": ["/js/sluice-deamp.js"], "run_at": "document_end",
})
(x / "manifest.json").write_text(json.dumps(m, indent=2))
# Daftar tambahan yang menyala sejak pasang pertama, mendekati Brave Shields.
# Daftarnya diperbarui sendiri oleh ekstensi, terlepas dari versi iBlock.
p = x / "assets" / "assets.json"
assets = json.loads(p.read_text())
for key in ("IDN-0", "adguard-spyware-url", "ublock-annoyances",
            "adguard-popup-overlays", "adguard-mobile-app-banners", "adguard-other-annoyances", "adguard-widgets"):
    assets[key].pop("off")
# Registri dari GitHub akan mencabut pilihan di atas, jadi hanya salinan lokal
# yang dipakai. Isi daftar filter tetap diperbarui dari sumbernya masing-masing.
assets["assets.json"]["contentURL"] = ["assets/assets.json"]
p.write_text(json.dumps(assets, indent=1, ensure_ascii=False))
for lang in ("en", "id"):
    p = x / "_locales" / lang / "messages.json"
    p.write_text(p.read_text().replace("uBlock Origin", "iBlock").replace("uBlock\u2080", "iBlock"))
page = x / "background.html"
html = page.read_text()
assert "</body>" in html
page.write_text(html.replace("</body>", '<script src="js/sluice-report.js" type="module"></script>\n<script src="js/sluice-bg.js" type="module"></script>\n<script src="js/sluice-consent.js" type="module"></script>\n<script src="js/sluice-watch-bg.js" type="module"></script>\n</body>'))
PY
cp "$ROOT"/ublock-theme/sluice{-report,-api,-bg,-popup,-consent,-fp,-fp-gate,-deamp,-grade,-watch,-watch-bg,-test,-speed,}.js "$X/js/"
cp "$ROOT"/ublock-theme/sluice{,-popup,-speed}.css "$X/css/"
cp "$ROOT"/ublock-theme/sluice{,-popup,-test,-speed}.html "$X/"
for f in "$X"/img/icon_{16,32,64}-warn.png "$X"/img/icon_{16,32,64,128}{,-off,-loading}.png; do
  [[ -f $f || $f == *-warn.png ]] || continue
  size=$(basename "$f" .png); size=${size#icon_}; size=${size%%-*}
  color='#2456a6'; [[ $f == *-off.png ]] && color='#6b7078'; [[ $f == *-loading.png ]] && color='#8aa4cc'; [[ $f == *-warn.png ]] && color='#d97706'
  magick -size 128x128 xc:none -fill "$color" -draw "path 'M64,6 L114,24 L114,62 C114,92 92,112 64,122 C36,112 14,92 14,62 L14,24 Z'" \
    -fill white -draw 'circle 64,40 64,50' -draw 'roundrectangle 54,56 74,94 8,8' -resize "${size}x${size}" "$f"
done
# Skrip Sluice memakai modul dalam uBlock. Rilis baru bisa mengubah ekspornya,
# dan modul yang gagal dimuat mematikan fiturnya tanpa pesan.
python3 -I - "$X/js" <<'PY'
import pathlib, re, sys
js = pathlib.Path(sys.argv[1])
for f in js.glob("sluice*.js"):
    for clause, target in re.findall(r"^import\s+([^'\"]+?)\s+from\s+['\"](\./[^'\"]+)['\"]", f.read_text(encoding="utf-8"), re.M):
        module = (js / target).read_text(encoding="utf-8")
        named = re.search(r"\{([^}]*)\}", clause)
        names = [n.split()[0] for n in named[1].split(",") if n.strip()] if named else []
        exported = " ".join(re.findall(r"^export\s*\{([^}]*)\}", module, re.M)).replace(",", " ").split()
        missing = [n for n in names if n not in exported
                   and not re.search(rf"^export\b[^\n]*?\b{n}\b", module, re.M)]
        if not clause.startswith(("{", "*")) and not re.search(r"^export default\b", module, re.M):
            missing.append("default")
        assert not missing, f"{f.name}: {target} tidak lagi mengekspor {missing}"
PY
rm -f "$OUT"
(cd "$X" && zip -qr "$OUT" .)
echo "$OUT"
