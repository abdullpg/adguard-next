#!/usr/bin/env bash
# Smoke test untuk AdGuard Home (Sluice). Memanggil endpoint utama dan mencetak
# status tiap endpoint. Aman dijalankan: tidak mengubah konfigurasi.
#
# Pemakaian:
#   ADGUARD_URL=http://127.0.0.1:3000 ADGUARD_USER=admin ADGUARD_PASS='...' ./smoke-test.sh
#
# Butuh: bash, curl, python3 (hanya untuk merapikan JSON).

set -u

BASE="${ADGUARD_URL:-http://127.0.0.1:3000}"
USER_NAME="${ADGUARD_USER:-admin}"
PASS="${ADGUARD_PASS:?set ADGUARD_PASS ke password admin}"
API="$BASE/control"
JAR="$(mktemp)"
trap 'rm -f "$JAR"' EXIT

ok=0
fail=0

# check <nama> <metode> <path> [body] — mencetak status HTTP dan menghitung hasil.
check() {
  local name="$1" method="$2" path="$3" body="${4:-}"
  local args=(-s -m 20 -b "$JAR" -o /dev/null -w '%{http_code}' -X "$method")
  if [ -n "$body" ]; then
    args+=(-H 'Content-Type: application/json' -d "$body")
  fi
  local code
  code="$(curl "${args[@]}" "$API$path")"
  if [ "$code" = "200" ]; then
    ok=$((ok + 1))
    printf 'OK    %-28s %s\n' "$name" "$code"
  else
    fail=$((fail + 1))
    printf 'FAIL  %-28s %s\n' "$name" "$code"
  fi
}

echo "Target: $BASE"

login_code="$(curl -s -m 10 -c "$JAR" -o /dev/null -w '%{http_code}' \
  -H 'Content-Type: application/json' \
  -d "{\"name\":\"$USER_NAME\",\"password\":\"$PASS\"}" "$API/login")"
if [ "$login_code" != "200" ]; then
  echo "FAIL  login                        $login_code  (cek ADGUARD_USER/ADGUARD_PASS dan alamat)"
  exit 1
fi
echo "OK    login                        200"

check "status"                 GET  /status
check "dns config"             GET  /dns_info
check "statistics"             GET  "/stats?recent=3600000"
check "query log"              GET  "/querylog?limit=5"
check "filter lists"           GET  /filtering/status
check "clients"                GET  /clients
check "config export"          GET  /config/export
check "snapshots"              GET  /snapshots
check "stats compare"          GET  "/stats/compare?recent=3600000"
check "anomalies"              GET  "/anomalies?recent=3600000"
check "upstream history"       GET  /diagnostics/upstream/history
check "profiles"               GET  /profiles
check "resolver diagnostics"   POST /diagnostics/resolver '{"upstream":"9.9.9.9"}'
check "upstream probe"         POST /diagnostics/upstream  '{"upstream":"9.9.9.9","attempts":2}'

echo
echo "Hasil: $ok OK, $fail gagal"
[ "$fail" -eq 0 ]
