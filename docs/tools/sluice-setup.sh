#!/usr/bin/env bash
# sluice-setup.sh: satu tempat untuk menyiapkan Sluice, WARP, dan (nanti) WireGuard.
#
# Perintah:
#   warp-up                       aktifkan WARP dengan mode yang didukung versi ini
#   warp-down                     matikan WARP
#   warp-status                   tampilkan status, versi, dan mode WARP
#   warp-unit                     cetak drop-in systemd agar WARP ikut aktif saat Sluice nyala
#   keys                          buat kunci WireGuard lokal (sekali saja, cadangan)
#   wg-conf <endpoint> <pubkey>   tulis wg0.conf untuk server (VPS), cadangan
#   check                         periksa Sluice, DNS, WARP, dan WireGuard
#   doctor                        sama seperti check, plus uji query lewat Sluice
#   leak-test                     tes kebocoran DNS dan jalur WARP
#   warp-split-list               tampilkan hostname yang dikecualikan dari WARP (split tunnel)
#   warp-split-add <host>         tambah hostname ke split tunnel (bypass WARP)
#   warp-split-remove <host>      hapus hostname dari split tunnel
#
# Perintah yang butuh root tidak dijalankan skrip ini. Skrip hanya mencetak
# perintah sudo yang perlu kamu jalankan sendiri.
#
# Kunci privat tidak pernah dicetak ke layar atau dikirim ke mana pun.

set -euo pipefail

SLUICE_HOME="${SLUICE_HOME:-$HOME/.local/share/sluice}"
WG_DIR="$SLUICE_HOME/wireguard"
WG_CONF="$WG_DIR/wg0.conf"
PRIV_KEY="$WG_DIR/private.key"
PUB_KEY="$WG_DIR/public.key"
TUNNEL_ADDR="${TUNNEL_ADDR:-10.66.66.2/32}"
SLUICE_SERVICE="sluice-dns.service"
SELF="$(readlink -f "$0")"
TRACE_URL="https://www.cloudflare.com/cdn-cgi/trace"

die() { echo "error: $*" >&2; exit 1; }

need() { command -v "$1" >/dev/null 2>&1 || die "perintah '$1' tidak ditemukan"; }

# ---------- WARP ----------

warp_cli() { warp-cli --accept-tos "$@"; }

# Versi dibaca dari output warp-cli. Hanya untuk ditampilkan dan dilaporkan.
warp_version() {
  warp-cli --version 2>/dev/null | head -1 | awk '{print $NF}' || echo "tidak diketahui"
}

# Daftar mode yang didukung versi terpasang, diambil dari bantuan `warp-cli mode`.
warp_modes() {
  warp-cli mode --help 2>/dev/null | sed -n 's/^ *- \([a-z_+]*\):.*/\1/p'
}

# Pilih mode terbaik yang didukung. tunnel_only membuat tunnel tanpa mengambil alih DNS,
# jadi DNS Sluice tetap dipakai. Kalau tidak ada, pakai warp sebagai cadangan.
warp_pick_mode() {
  local modes m
  modes=$(warp_modes)
  for m in tunnel_only warp; do
    if grep -qx "$m" <<<"$modes"; then
      echo "$m"
      return 0
    fi
  done
  die "tidak ada mode WARP yang cocok untuk versi $(warp_version)"
}

warp_is_connected() {
  warp_cli status 2>/dev/null | grep -q "Status update: Connected"
}

# Memeriksa lewat jalur yang sama dengan lalu lintas biasa: warp=on di cdn-cgi/trace.
warp_verified() {
  # Tunnel butuh beberapa detik setelah tersambung; satu percobaan sering gagal saat start.
  local i
  for i in 1 2 3 4 5; do
    curl -s --max-time 5 "$TRACE_URL" | grep -q '^warp=on' && return 0
    sleep 2
  done
  return 1
}

cmd_warp_up() {
  need warp-cli
  need curl
  local mode
  mode=$(warp_pick_mode)
  echo "versi WARP: $(warp_version), mode yang dipakai: $mode"

  warp_cli mode "$mode" >/dev/null || die "gagal mengatur mode WARP (apakah sudah terdaftar? cek warp-cli registration show)"
  warp_cli connect >/dev/null || die "gagal menghubungkan WARP"

  local i
  for i in $(seq 1 15); do
    warp_is_connected && break
    sleep 1
  done

  if warp_is_connected && warp_verified; then
    echo "WARP aktif, warp=on terverifikasi"
  else
    warp_cli disconnect >/dev/null 2>&1 || true
    die "WARP tidak terverifikasi, dimatikan lagi. DNS Sluice tidak diubah."
  fi
}

cmd_warp_down() {
  need warp-cli
  warp_cli disconnect >/dev/null || true
  echo "WARP dimatikan"
}

cmd_warp_status() {
  need warp-cli
  echo "versi WARP: $(warp_version)"
  echo "mode yang didukung: $(warp_modes | tr '\n' ' ')"
  warp_cli status 2>/dev/null | head -2 || echo "status tidak tersedia"
}

# Menulis drop-in systemd ke folder Sluice. Pemasangan ke /etc butuh sudo, jadi hanya ditampilkan.
cmd_warp_unit() {
  local dir="$SLUICE_HOME/systemd"
  local file="$dir/warp.conf"
  mkdir -p "$dir"
  cat > "$file" <<UNIT
[Service]
# Tunggu DNS Sluice siap, lalu aktifkan WARP. Gagal di sini tidak menghentikan Sluice.
ExecStartPost=-/bin/sh -c 'sleep 5 && ${SELF} warp-up'
ExecStop=-${SELF} warp-down
UNIT
  chmod 644 "$file"
  echo "drop-in ditulis ke $file"
  echo "Pasang dengan perintah ini (dijalankan sendiri, butuh sudo):"
  echo "  sudo install -D -m 644 $file /etc/systemd/system/${SLUICE_SERVICE}.d/warp.conf"
  echo "  sudo systemctl daemon-reload"
  echo "  sudo systemctl restart ${SLUICE_SERVICE}"
}

# ---------- WireGuard (cadangan, tidak aktif) ----------

# Kunci X25519 dibuat dengan Python cryptography, supaya tidak butuh wireguard-tools.
cmd_keys() {
  need python3
  mkdir -p "$WG_DIR"
  chmod 700 "$WG_DIR"

  if [[ -f "$PRIV_KEY" ]]; then
    echo "kunci sudah ada di $WG_DIR, tidak dibuat ulang"
    return 0
  fi

  python3 - "$PRIV_KEY" "$PUB_KEY" <<'PY'
import base64, os, sys
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from cryptography.hazmat.primitives import serialization

priv = X25519PrivateKey.generate()
raw_priv = priv.private_bytes(
    serialization.Encoding.Raw, serialization.PrivateFormat.Raw, serialization.NoEncryption())
raw_pub = priv.public_key().public_bytes(
    serialization.Encoding.Raw, serialization.PublicFormat.Raw)

fd = os.open(sys.argv[1], os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w") as f:
    f.write(base64.b64encode(raw_priv).decode() + "\n")
with open(sys.argv[2], "w") as f:
    f.write(base64.b64encode(raw_pub).decode() + "\n")
PY
  echo "kunci dibuat: $PUB_KEY (kunci publik, boleh dibagikan ke server)"
}

cmd_wg_conf() {
  [[ $# -eq 2 ]] || die "pemakaian: wg-conf <endpoint host:port> <pubkey server>"
  local endpoint="$1" server_pub="$2"
  [[ -f "$PRIV_KEY" ]] || die "kunci belum ada, jalankan: $SELF keys"

  umask 077
  cat > "$WG_CONF" <<CONF
[Interface]
PrivateKey = $(cat "$PRIV_KEY")
Address = $TUNNEL_ADDR
Table = auto

[Peer]
PublicKey = $server_pub
Endpoint = $endpoint
AllowedIPs = 0.0.0.0/0, ::/0
PersistentKeepalive = 25
CONF
  chmod 600 "$WG_CONF"
  echo "wg0.conf ditulis ke $WG_CONF (kunci privat tidak ditampilkan)"
  echo "Untuk mengaktifkan, jalankan sendiri: sudo wg-quick up $WG_CONF"
}

# ---------- Pemeriksaan ----------

sluice_status() {
  if systemctl is-active --quiet "$SLUICE_SERVICE"; then
    echo "sluice: aktif"
  else
    echo "sluice: TIDAK aktif"
  fi
  if systemctl is-enabled --quiet "$SLUICE_SERVICE"; then
    echo "autostart: aktif"
  else
    echo "autostart: tidak aktif"
  fi
}

ports_status() {
  local p
  for p in "127.0.0.1:53" "[::1]:53" "127.0.0.1:443" "127.0.0.1:853" "127.0.0.1:5443"; do
    if ss -lntu 2>/dev/null | awk '{print $5}' | grep -qF "$p"; then
      echo "listen $p: ok"
    else
      echo "listen $p: tidak terlihat"
    fi
  done
}

dns_status() {
  local ns
  ns=$(grep '^nameserver' /etc/resolv.conf | awk '{print $2}' | tr '\n' ' ')
  echo "resolv.conf: $ns"
}

warp_status_line() {
  if ! command -v warp-cli >/dev/null 2>&1; then
    echo "warp: belum terpasang"
    return 0
  fi
  if warp_is_connected; then
    echo "warp: terhubung (versi $(warp_version))"
  else
    echo "warp: tidak terhubung (versi $(warp_version))"
  fi
}

wg_status() {
  if [[ -f "$WG_CONF" ]]; then
    echo "wg0.conf: ada (cadangan)"
  else
    echo "wg0.conf: belum dibuat (cadangan, tidak dipakai saat ini)"
  fi
}

# Gateway LAN harus tetap bisa dijangkau walaupun WARP aktif.
lan_status() {
  local gw
  gw=$(ip route show default 2>/dev/null | awk '{print $3; exit}')
  if [[ -z "$gw" ]]; then
    echo "lan: tidak ada default gateway"
    return 0
  fi
  if ping -c 1 -W 2 "$gw" >/dev/null 2>&1; then
    echo "lan: gateway $gw terjangkau"
  else
    echo "lan: gateway $gw TIDAK terjangkau"
  fi
}

cmd_check() {
  sluice_status
  ports_status
  dns_status
  warp_status_line
  lan_status
  wg_status
}

cmd_doctor() {
  cmd_check
  need dig
  local out
  out=$(dig +short example.com @127.0.0.1 2>/dev/null | head -1 || true)
  if [[ -n "$out" ]]; then
    echo "query example.com lewat Sluice: ok ($out)"
  else
    echo "query example.com lewat Sluice: GAGAL"
  fi
  out=$(dig +short doubleclick.net @127.0.0.1 2>/dev/null | head -1 || true)
  echo "query doubleclick.net lewat Sluice: ${out:-kosong} (0.0.0.0 berarti diblokir)"
}

# Tes kebocoran: DNS sistem harus lewat Sluice, dan DNS langsung ke luar harus gagal.
cmd_leak_test() {
  need dig
  local ns out
  echo "1. resolver sistem:"
  ns=$(grep '^nameserver' /etc/resolv.conf | awk '{print $2}' | tr '\n' ' ')
  echo "   $ns"
  if grep -q '^nameserver 127\.0\.0\.1' /etc/resolv.conf; then
    echo "   ok: DNS sistem lewat Sluice"
  else
    echo "   GAGAL: DNS sistem tidak lewat Sluice"
  fi

  echo "2. DNS langsung ke resolver publik (8.8.8.8), melewati Sluice:"
  out=$(dig +short example.com @8.8.8.8 +time=3 +tries=1 2>/dev/null | head -1 || true)
  if [[ -n "$out" ]]; then
    echo "   BOCOR: aplikasi yang hardcode DNS bisa melewati Sluice (jawaban: $out)"
  else
    echo "   ok: DNS langsung ke luar tidak menjawab"
  fi

  echo "3. koneksi DNS keluar yang sedang aktif (port 53 dan 853):"
  out=$(ss -tun state established '( dport = :53 or dport = :853 )' 2>/dev/null | tail -n +2 || true)
  if [[ -z "$out" ]]; then
    echo "   ok: tidak ada"
  else
    echo "$out" | sed 's/^/   /'
  fi

  echo "4. jalur keluar (warp=on):"
  if curl -s --max-time 8 "$TRACE_URL" | grep -q '^warp=on'; then
    echo "   ok: lalu lintas lewat WARP"
  else
    echo "   TIDAK: WARP tidak aktif"
  fi
}

cmd_warp_split_list() {
  need warp-cli
  echo "=== Split tunnel hosts (bypass WARP) ==="
  warp-cli tunnel host list
}

cmd_warp_split_add() {
  local host="${1:-}"
  if [[ -z "$host" ]]; then
    echo "Usage: $0 warp-split-add <hostname>" >&2
    exit 1
  fi
  need warp-cli
  warp-cli tunnel host add "$host"
  echo "Added: $host"
  warp-cli tunnel host list
}

cmd_warp_split_remove() {
  local host="${1:-}"
  if [[ -z "$host" ]]; then
    echo "Usage: $0 warp-split-remove <hostname>" >&2
    exit 1
  fi
  need warp-cli
  warp-cli tunnel host remove "$host"
  echo "Removed: $host"
  warp-cli tunnel host list
}

usage() {
  sed -n '2,16p' "$0"
}

case "${1:-}" in
  warp-up) cmd_warp_up ;;
  warp-down) cmd_warp_down ;;
  warp-status) cmd_warp_status ;;
  warp-unit) cmd_warp_unit ;;
  keys) cmd_keys ;;
  wg-conf) shift; cmd_wg_conf "$@" ;;
  check) cmd_check ;;
  doctor) cmd_doctor ;;
  leak-test) cmd_leak_test ;;
  warp-split-list) cmd_warp_split_list ;;
  warp-split-add) shift; cmd_warp_split_add "$@" ;;
  warp-split-remove) shift; cmd_warp_split_remove "$@" ;;
  *) usage; exit 1 ;;
esac
