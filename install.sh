#!/usr/bin/env bash
# Sluice installer.  Installs the binary, a dedicated service user, a hardened
# systemd unit and a first configuration, then creates the admin account
# through the server's own setup API.
#
#   sudo ./install.sh --admin-user alice            # download the latest release
#   sudo ./install.sh --binary ./sluice --dry-run   # show the plan, change nothing
#   sudo ./install.sh --uninstall [--purge]
#
# A real run needs root.  --help and --dry-run do not.
set -Eeuo pipefail

REPO="abdullpg/adguard-next"
BASE_URL=""
FROM_SOURCE=0
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
VERSION="latest"
BINARY=""
SHA256=""
ADMIN_USER=""
PASSWORD_FILE=""
WEB_ADDR="127.0.0.1:3000"
DNS_PORT="53"
UPSTREAMS=()
BOOTSTRAPS=()
WITH_WARP=0
ACCEPT_WARP_TOS=0
SET_SYSTEM_DNS=0
DRY_RUN=0
UNINSTALL=0
PURGE=0
ASSUME_YES=0

PREFIX="/opt/sluice"
STATE_DIR="/var/lib/sluice"
LOG_DIR="/var/log/sluice"
UNIT="/etc/systemd/system/sluice.service"
SVC_USER="sluice"
TMP=""

usage() {
  cat <<'EOF'
Usage: install.sh [options]

Install
  --admin-user NAME       administrator name (asked if missing)
  --password-file FILE    read the password from FILE (first line); asked if missing
  --version TAG           release tag to download (default: latest)
  --binary PATH           use a local binary instead of downloading
  --from-source           build from source instead of downloading a release (also the fallback
                          when no release exists and this script sits in a checkout)
  --sha256 HEX            expected SHA-256 of the downloaded archive or binary
  --repo OWNER/REPO       release source (default: abdullpg/adguard-next)
  --base-url URL          download from URL instead of GitHub (a mirror, or a local test server)
  --upstream URL          upstream resolver, repeatable (default: Quad9 DoH)
  --bootstrap IP          bootstrap resolver, repeatable (default: Quad9)
  --web-addr HOST:PORT    web UI address (default: 127.0.0.1:3000)
  --dns-port PORT         DNS port on 127.0.0.1 and ::1 (default: 53)
  --set-system-dns        point the active NetworkManager connection at Sluice
  --with-warp             install Cloudflare WARP and run it in tunnel-only mode
  --accept-warp-tos       accept Cloudflare's terms for WARP (required by --with-warp)

Other
  --dry-run               print what would happen; change nothing
  --yes                   do not ask for confirmation
  --uninstall [--purge]   remove Sluice; --purge also deletes data and the user
  -h, --help
EOF
}

log()  { printf '==> %s\n' "$*"; }
warn() { printf 'warning: %s\n' "$*" >&2; }
die()  { trap - ERR; printf 'error: %s\n' "$*" >&2; exit 1; }

cleanup() {
  if [[ -n "$TMP" && -d "$TMP" ]]; then rm -rf "$TMP"; fi
}
trap cleanup EXIT
trap 'die "failed at line $LINENO"' ERR

# run executes a command, or only prints it in a dry run.
run() {
  if ((DRY_RUN)); then
    printf '+ %s\n' "$*"
  else
    "$@"
  fi
}

# write_file PATH MODE OWNER:GROUP, content on stdin.
write_file() {
  local path="$1" mode="$2" owner="$3"
  if ((DRY_RUN)); then
    printf '+ write %s (mode %s, owner %s)\n' "$path" "$mode" "$owner"
    cat >/dev/null
    return
  fi
  local tmp="${path}.new"
  cat >"$tmp"
  chmod "$mode" "$tmp"
  chown "$owner" "$tmp"
  mv -f "$tmp" "$path"
}

confirm() {
  ((ASSUME_YES || DRY_RUN)) && return 0
  local ans
  read -r -p "$1 [y/N] " ans
  [[ "$ans" == y || "$ans" == Y ]]
}

parse_args() {
  while (($#)); do
    case "$1" in
      --admin-user) ADMIN_USER="${2:?}"; shift 2 ;;
      --password-file) PASSWORD_FILE="${2:?}"; shift 2 ;;
      --version) VERSION="${2:?}"; shift 2 ;;
      --binary) BINARY="${2:?}"; shift 2 ;;
      --sha256) SHA256="${2:?}"; shift 2 ;;
      --repo) REPO="${2:?}"; shift 2 ;;
      --from-source) FROM_SOURCE=1; shift ;;
      --base-url) BASE_URL="${2:?}"; shift 2 ;;
      --upstream) UPSTREAMS+=("${2:?}"); shift 2 ;;
      --bootstrap) BOOTSTRAPS+=("${2:?}"); shift 2 ;;
      --web-addr) WEB_ADDR="${2:?}"; shift 2 ;;
      --dns-port) DNS_PORT="${2:?}"; shift 2 ;;
      --set-system-dns) SET_SYSTEM_DNS=1; shift ;;
      --with-warp) WITH_WARP=1; shift ;;
      --accept-warp-tos) ACCEPT_WARP_TOS=1; shift ;;
      --dry-run) DRY_RUN=1; shift ;;
      --yes) ASSUME_YES=1; shift ;;
      --uninstall) UNINSTALL=1; shift ;;
      --purge) PURGE=1; shift ;;
      -h | --help) usage; exit 0 ;;
      *) usage >&2; die "unknown option: $1" ;;
    esac
  done

  ((${#UPSTREAMS[@]})) || UPSTREAMS=("https://9.9.9.10/dns-query")
  ((${#BOOTSTRAPS[@]})) || BOOTSTRAPS=("9.9.9.10" "149.112.112.10")

  if ! [[ "$DNS_PORT" =~ ^[0-9]+$ ]] || ((DNS_PORT < 1 || DNS_PORT > 65535)); then die "--dns-port must be 1-65535"; fi
  [[ "$WEB_ADDR" =~ ^[^[:space:]]+:[0-9]+$ ]] || die "--web-addr must look like HOST:PORT"
  [[ -z "$SHA256" || "$SHA256" =~ ^[0-9a-fA-F]{64}$ ]] || die "--sha256 must be 64 hex digits"
  ((! WITH_WARP || ACCEPT_WARP_TOS)) || die "--with-warp needs --accept-warp-tos: you must accept Cloudflare's terms yourself"
}

require_root() {
  ((DRY_RUN)) && return 0
  [[ $EUID -eq 0 ]] || die "run with sudo: sudo $0 $*"
}

arch() {
  case "$(uname -m)" in
    x86_64 | amd64) echo amd64 ;;
    aarch64 | arm64) echo arm64 ;;
    *) die "unsupported CPU: $(uname -m)" ;;
  esac
}

preflight() {
  [[ "$(uname -s)" == Linux ]] || die "Linux only"
  command -v systemctl >/dev/null || die "systemd is required"
  local c
  for c in curl sha256sum tar install; do command -v "$c" >/dev/null || die "missing command: $c"; done
  if ((! UNINSTALL)); then
    if ! systemctl is-active --quiet sluice.service 2>/dev/null; then
      local fail=die
      ((DRY_RUN)) && fail=warn
      port_busy 127.0.0.1 "$DNS_PORT" && "$fail" "127.0.0.1:$DNS_PORT is already in use (another DNS server?). Stop it or pick --dns-port."
      port_busy "${WEB_ADDR%:*}" "${WEB_ADDR##*:}" && "$fail" "$WEB_ADDR is already in use. Pick another --web-addr."
    fi
  fi
  return 0
}

port_busy() {
  command -v ss >/dev/null || return 1
  ss -H -ltn "sport = :$2" 2>/dev/null | awk -v h="$1" '{n=split($4,a,":"); if ($4 ~ "^(0.0.0.0|\\*|\\[::\\]):" || $4 == h":"a[n]) f=1} END{exit !f}'
}

# ---------------------------------------------------------------- binary

is_checkout() { [[ -d "$SRC_DIR/Adguardhome" && -d "$SRC_DIR/adguard-next" ]]; }

# as_builder runs a command as the user who invoked sudo, never as root: a build
# runs package install scripts, which must not get root.
as_builder() {
  if [[ $EUID -eq 0 ]]; then
    [[ -n "${SUDO_USER:-}" && "$SUDO_USER" != root ]] || die "a source build must not run as root: start the installer with sudo from your own account (sudo --preserve-env=PATH ./install.sh --from-source ...), or use --binary"
    sudo -u "$SUDO_USER" -H env "PATH=$PATH" "$@"
  else
    "$@"
  fi
}

build_from_source() {
  local c missing=()
  for c in go node pnpm git; do command -v "$c" >/dev/null || missing+=("$c"); done
  ((${#missing[@]} == 0)) || die "building from source needs: ${missing[*]}. Install them (and keep your PATH with: sudo --preserve-env=PATH), or use a release or --binary."

  # $TMP stays root-owned.  Only this subdirectory belongs to the builder, so
  # nothing root writes (the cookie jar, the final binary) lives where the
  # builder can plant a symlink.
  local bdir="$TMP/build" src="$SRC_DIR"
  mkdir -m 700 "$bdir"
  [[ $EUID -ne 0 ]] || chown "$SUDO_USER" "$bdir"

  if ! is_checkout; then
    log "no local checkout: cloning https://github.com/${REPO}"
    src="$bdir/src"
    if ((DRY_RUN)); then
      printf '+ git clone --depth 1 https://github.com/%s %s\n' "$REPO" "$src"
    else
      if [[ "$VERSION" == latest ]]; then
        as_builder git clone --depth 1 "https://github.com/${REPO}.git" "$src"
      else
        as_builder git clone --depth 1 --branch "$VERSION" "https://github.com/${REPO}.git" "$src"
      fi
    fi
  fi

  local ver="dev" ts
  ver="$(git -C "$src" describe --tags --always --dirty 2>/dev/null || echo dev)"
  ts="$(git -C "$src" log -1 --format=%ct 2>/dev/null || date +%s)"
  local pkg="github.com/AdguardTeam/AdGuardHome/internal/version"

  log "building the web UI and the server (version $ver); this takes a few minutes"
  if ((DRY_RUN)); then
    printf '+ make -C %s/Adguardhome ui-deps ui-build   (as %s)\n' "$src" "${SUDO_USER:-$USER}"
    printf '+ go build -trimpath -o %s/build/sluice . then copy as root\n' "$TMP"
    : >"$TMP/sluice"
    return
  fi

  as_builder make -C "$src/Adguardhome" ui-deps ui-build
  (
    cd "$src/Adguardhome"
    as_builder env CGO_ENABLED=0 go build -trimpath \
      -ldflags "-s -w -X ${pkg}.version=${ver} -X ${pkg}.channel=release -X ${pkg}.committime=${ts}" \
      -o "$bdir/sluice" .
  )
  take_artifact "$bdir/sluice" "$TMP/sluice"
}

# take_artifact copies a file the builder produced into a root-owned path.  It
# opens the file once, checks that the open descriptor is a regular file, and
# copies from that descriptor, so a symlink swapped in afterwards is not followed.
take_artifact() {
  local from="$1" to="$2"
  [[ -f "$from" && ! -L "$from" ]] || die "the build produced no regular file at $from"
  exec 3<"$from"
  if [[ "$(stat -L -c %F /dev/fd/3)" != "regular file" ]]; then
    exec 3<&-
    die "the build output is not a regular file"
  fi
  cat <&3 >"$to"
  exec 3<&-
  chmod 755 "$to"
  [[ -s "$to" ]] || die "the build produced an empty binary"
}

fetch_binary() {
  TMP="$(mktemp -d)"
  if ((FROM_SOURCE)); then
    build_from_source
    return
  fi

  if [[ -n "$BINARY" ]]; then
    [[ -f "$BINARY" ]] || die "--binary: no such file: $BINARY"
    if [[ -n "$SHA256" ]]; then
      echo "$SHA256  $BINARY" | sha256sum -c --quiet - || die "SHA-256 of $BINARY does not match"
    fi
    cp "$BINARY" "$TMP/sluice"
    return
  fi

  local a base asset
  a="$(arch)"
  if [[ "$VERSION" == latest ]]; then
    base="${BASE_URL:-https://github.com/${REPO}/releases/latest/download}"
    asset="sluice_linux_${a}.tar.gz"
  else
    base="${BASE_URL:-https://github.com/${REPO}/releases/download/${VERSION}}"
    asset="sluice_${VERSION}_linux_${a}.tar.gz"
  fi

  log "downloading $asset from $REPO ($VERSION)"
  if ((DRY_RUN)); then
    printf '+ curl -fsSL %s/%s\n+ curl -fsSL %s/SHA256SUMS\n+ verify SHA-256, extract\n' "$base" "$asset" "$base"
    : >"$TMP/sluice"
    return
  fi

  if ! curl -fsSL --retry 3 -o "$TMP/$asset" "$base/$asset"; then
    if is_checkout && confirm "No release found at $base. Build from this source checkout instead?"; then
      build_from_source
      return
    fi

    die "download failed: $base/$asset (no release yet?). Build from source with: sudo --preserve-env=PATH $0 --from-source"
  fi
  if [[ -n "$SHA256" ]]; then
    echo "$SHA256  $TMP/$asset" | sha256sum -c --quiet - || die "SHA-256 of the archive does not match --sha256"
  else
    curl -fsSL --retry 3 -o "$TMP/SHA256SUMS" "$base/SHA256SUMS" || die "download failed: $base/SHA256SUMS"
    # The sums come from the same place as the archive: this catches a corrupt
    # download, not a compromised release.  Pass --sha256 from another source for that.
    (cd "$TMP" && grep -F " $asset" SHA256SUMS | sha256sum -c --quiet -) || die "checksum mismatch for $asset"
    warn "checksum verified against the release's own SHA256SUMS; use --sha256 to pin it independently"
  fi
  tar -xzf "$TMP/$asset" -C "$TMP" sluice || die "archive does not contain a 'sluice' binary"
}

install_binary() {
  run install -d -m 755 -o root -g root "$PREFIX" "$PREFIX/bin"
  if [[ -f "$PREFIX/bin/sluice" ]]; then
    run cp -p "$PREFIX/bin/sluice" "$PREFIX/bin/sluice.prev"
  fi
  run install -m 755 -o root -g root "$TMP/sluice" "$PREFIX/bin/sluice.new"
  run mv -f "$PREFIX/bin/sluice.new" "$PREFIX/bin/sluice"
}

# ---------------------------------------------------------------- service

create_user_and_dirs() {
  if ! id -u "$SVC_USER" >/dev/null 2>&1; then
    run useradd --system --home-dir "$STATE_DIR" --shell /usr/sbin/nologin --user-group "$SVC_USER"
  fi
  run install -d -m 750 -o "$SVC_USER" -g "$SVC_USER" "$STATE_DIR" "$LOG_DIR"
}

write_unit() {
  write_file "$UNIT" 644 root:root <<EOF
[Unit]
Description=Sluice DNS
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=300
StartLimitBurst=5

[Service]
User=${SVC_USER}
Group=${SVC_USER}
ExecStart=${PREFIX}/bin/sluice -w ${STATE_DIR} --web-addr ${WEB_ADDR} --no-check-update -l ${LOG_DIR}/sluice.log
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK
RestrictNamespaces=yes
LockPersonality=yes
ReadWritePaths=${STATE_DIR} ${LOG_DIR}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF
  run systemctl daemon-reload
}

wait_http() {
  local url="$1" i
  for i in $(seq 1 40); do
    curl -fsS -o /dev/null --max-time 2 "$url" 2>/dev/null && return 0
    sleep 0.5
  done
  return 1
}

# ---------------------------------------------------------------- setup API

json_escape() {
  local s="$1"
  [[ "$s" != *[[:cntrl:]]* ]] || die "the password must not contain control characters"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  printf '%s' "$s"
}

read_credentials() {
  if [[ -z "$ADMIN_USER" ]]; then
    if ((DRY_RUN)); then ADMIN_USER="admin"; else read -r -p "Administrator name: " ADMIN_USER; fi
  fi
  [[ "$ADMIN_USER" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || die "administrator name: letters, digits, . _ - only"

  if [[ -n "$PASSWORD_FILE" ]]; then
    [[ -f "$PASSWORD_FILE" ]] || die "no such file: $PASSWORD_FILE"
    [[ "$(stat -c %a "$PASSWORD_FILE")" =~ ^[0-7]00$ ]] || die "$PASSWORD_FILE must not be readable by others (chmod 600)"
    IFS= read -r PASSWORD <"$PASSWORD_FILE"
  elif ((DRY_RUN)); then
    PASSWORD="dry-run-password"
  else
    local again
    read -r -s -p "Password (min 10 characters): " PASSWORD; echo
    read -r -s -p "Repeat password: " again; echo
    [[ "$PASSWORD" == "$again" ]] || die "passwords do not match"
  fi
  ((${#PASSWORD} >= 10)) || die "the password must have at least 10 characters"
}

already_configured() { [[ -s "$STATE_DIR/AdGuardHome.yaml" ]]; }

configure_server() {
  local api="http://${WEB_ADDR}/control" web_ip="${WEB_ADDR%:*}" web_port="${WEB_ADDR##*:}"
  web_ip="${web_ip#[}"; web_ip="${web_ip%]}"

  if ((DRY_RUN)); then
    printf '+ POST %s/install/configure (admin %s, web %s, dns 127.0.0.1:%s)\n' "$api" "$ADMIN_USER" "$WEB_ADDR" "$DNS_PORT"
    printf '+ POST %s/login, then POST %s/dns_config (upstreams: %s)\n' "$api" "$api" "${UPSTREAMS[*]}"
    return
  fi

  wait_http "$api/install/get_addresses" || die "the service did not come up; see: journalctl -u sluice -n 50"

  log "creating the administrator account"
  # The body goes through stdin, never through the command line.
  curl -fsS --max-time 20 -H 'Content-Type: application/json' --data-binary @- "$api/install/configure" >/dev/null <<EOF || die "setup call failed"
{"web":{"ip":"${web_ip}","port":${web_port}},"dns":{"ip":"127.0.0.1","port":${DNS_PORT}},"username":"$(json_escape "$ADMIN_USER")","password":"$(json_escape "$PASSWORD")"}
EOF

  wait_http "http://${WEB_ADDR}/login.html" || die "the service did not restart after setup"

  local jar="$TMP/cookies"
  : >"$jar"; chmod 600 "$jar"
  curl -fsS --max-time 20 -c "$jar" -H 'Content-Type: application/json' --data-binary @- "$api/login" >/dev/null <<EOF || die "login with the new account failed"
{"name":"$(json_escape "$ADMIN_USER")","password":"$(json_escape "$PASSWORD")"}
EOF

  log "setting upstream resolvers"
  local ups bs
  ups="$(printf '"%s",' "${UPSTREAMS[@]}")"; ups="[${ups%,}]"
  bs="$(printf '"%s",' "${BOOTSTRAPS[@]}")"; bs="[${bs%,}]"
  curl -fsS --max-time 60 -b "$jar" -H 'Content-Type: application/json' --data-binary @- "$api/dns_config" >/dev/null <<EOF \
    || warn "the server rejected the upstream settings; set them in the web UI (DNS settings)"
{"upstream_dns":${ups},"bootstrap_dns":${bs},"upstream_mode":"load_balance"}
EOF
}

verify_dns() {
  if ((DRY_RUN)); then
    printf '+ dig @127.0.0.1 -p %s example.com (expects an answer)\n' "$DNS_PORT"
    return
  fi

  command -v dig >/dev/null || { warn "dig not found; skipping the DNS self-test"; return 0; }
  local _
  for _ in 1 2 3 4 5; do
    if [[ -n "$(dig +short +time=3 +tries=1 @127.0.0.1 -p "$DNS_PORT" example.com 2>/dev/null)" ]]; then
      log "DNS self-test passed"
      return 0
    fi
    sleep 2
  done
  warn "the DNS self-test got no answer; check your upstream settings and: journalctl -u sluice -n 50"
}

# ---------------------------------------------------------------- optional parts

setup_warp() {
  ((WITH_WARP)) || return 0
  confirm "Install Cloudflare WARP? It adds a network interface and routing rules." || { warn "skipping WARP"; return 0; }

  if ! command -v warp-cli >/dev/null; then
    command -v apt-get >/dev/null || die "automatic WARP install supports Debian/Ubuntu only; install cloudflare-warp yourself and rerun"
    command -v gpg >/dev/null || run apt-get install -y gnupg
    run bash -c 'curl -fsSL https://pkg.cloudflareclient.com/pubkey.gpg | gpg --yes --dearmor -o /usr/share/keyrings/cloudflare-warp-archive-keyring.gpg'
    run bash -c 'echo "deb [signed-by=/usr/share/keyrings/cloudflare-warp-archive-keyring.gpg] https://pkg.cloudflareclient.com/ $(. /etc/os-release; echo "${VERSION_CODENAME}") main" >/etc/apt/sources.list.d/cloudflare-client.list'
    run apt-get update
    run apt-get install -y cloudflare-warp
  fi

  run systemctl enable --now warp-svc.service
  if ((! DRY_RUN)); then
    warp-cli --accept-tos registration show >/dev/null 2>&1 || warp-cli --accept-tos registration new
  else
    printf '+ warp-cli registration new (if not registered)\n'
  fi

  local helper_src
  helper_src="$(dirname "$(readlink -f "$0")")/docs/tools/sluice-setup.sh"
  if [[ -f "$helper_src" ]]; then
    run install -m 755 -o root -g root "$helper_src" "$PREFIX/bin/sluice-setup.sh"
    run install -d -m 755 /etc/systemd/system/sluice.service.d
    write_file /etc/systemd/system/sluice.service.d/warp.conf 644 root:root <<EOF
[Service]
# Bring WARP up once Sluice answers DNS; a failure here does not stop Sluice.
ExecStartPost=-/bin/sh -c 'sleep 5 && ${PREFIX}/bin/sluice-setup.sh warp-up'
ExecStop=-${PREFIX}/bin/sluice-setup.sh warp-down
EOF
    run systemctl daemon-reload
  else
    warn "docs/tools/sluice-setup.sh not found next to the installer; WARP was installed but not wired to Sluice"
  fi
}

set_system_dns() {
  ((SET_SYSTEM_DNS)) || return 0
  command -v nmcli >/dev/null || { warn "NetworkManager (nmcli) not found; set your DNS to 127.0.0.1 manually"; return 0; }
  local con
  con="$(nmcli -t -f NAME,TYPE con show --active | awk -F: '$2 !~ /tun|bridge|loopback|wireguard/ {print $1; exit}')"
  [[ -n "$con" ]] || { warn "no active connection found"; return 0; }
  confirm "Point '$con' at Sluice (127.0.0.1 and ::1)?" || return 0

  if ((! DRY_RUN)); then
    nmcli -g ipv4.dns,ipv4.ignore-auto-dns,ipv6.dns,ipv6.ignore-auto-dns con show "$con" >"$STATE_DIR/nm-backup.txt"
    printf '%s\n' "$con" >>"$STATE_DIR/nm-backup.txt"
  fi
  run nmcli con mod "$con" ipv4.dns 127.0.0.1 ipv4.ignore-auto-dns yes ipv6.dns ::1 ipv6.ignore-auto-dns yes
  run nmcli con up "$con"
  log "previous DNS settings saved in $STATE_DIR/nm-backup.txt"
}

# ---------------------------------------------------------------- uninstall

uninstall() {
  confirm "Remove Sluice${PURGE:+ and its data}?" || exit 1
  run systemctl disable --now sluice.service || true
  run rm -f "$UNIT"
  run rm -rf /etc/systemd/system/sluice.service.d
  run systemctl daemon-reload
  run rm -rf "$PREFIX"
  if ((PURGE)); then
    run rm -rf "$STATE_DIR" "$LOG_DIR"
    id -u "$SVC_USER" >/dev/null 2>&1 && run userdel "$SVC_USER"
  else
    log "kept $STATE_DIR and $LOG_DIR (use --purge to delete them)"
  fi
  log "if you used --set-system-dns, restore the DNS settings listed in $STATE_DIR/nm-backup.txt"
}

# ---------------------------------------------------------------- main

main() {
  parse_args "$@"
  require_root "$@"
  preflight

  if ((UNINSTALL)); then
    uninstall
    return
  fi

  if already_configured; then
    log "an existing configuration was found: upgrading the binary only"
  else
    read_credentials
  fi

  fetch_binary
  create_user_and_dirs
  install_binary
  write_unit
  setup_warp
  # enable = start at every boot; restart = pick up a new binary or unit now.
  run systemctl enable sluice.service
  run systemctl restart sluice.service
  already_configured || configure_server
  verify_dns
  set_system_dns

  log "done"
  cat <<EOF

Web UI : http://${WEB_ADDR}
DNS    : 127.0.0.1:${DNS_PORT} and [::1]:${DNS_PORT}
Logs   : journalctl -u sluice -f   and   ${LOG_DIR}/sluice.log
Test   : dig @127.0.0.1 -p ${DNS_PORT} example.com
EOF
  ((DRY_RUN)) && echo "(dry run: nothing was changed)"
  return 0
}

# Sourcing the file (for tests) must not run the installer.
[[ "${BASH_SOURCE[0]}" != "$0" ]] || main "$@"
