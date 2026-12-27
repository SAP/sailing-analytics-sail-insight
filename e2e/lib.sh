#!/usr/bin/env bash
# Shared variables/arrays are consumed by scripts sourcing this file.
# shellcheck disable=SC2034
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
E2E_WORK_DIR="${E2E_WORK_DIR:-$ROOT_DIR/e2e/work}"
E2E_ARTIFACTS_DIR="${E2E_ARTIFACTS_DIR:-$ROOT_DIR/e2e/artifacts}"
E2E_BACKEND_URL="${E2E_BACKEND_URL:-http://127.0.0.1:8888}"
E2E_USE_EXISTING_BACKEND="${E2E_USE_EXISTING_BACKEND:-0}"
E2E_BACKEND_IMAGE="${E2E_BACKEND_IMAGE:-ghcr.io/sap/sailing-analytics:main-202609252301}"
E2E_COMPOSE_PROJECT="${E2E_COMPOSE_PROJECT:-sail-insight-e2e}"
E2E_BACKEND_SERVER_NAME="${E2E_BACKEND_SERVER_NAME:-sail-insight-e2e}"
E2E_EXPECTED_APP_ID="org.sailyachtresearch.sailinsight"
E2E_APP_ID="${E2E_APP_ID:-$E2E_EXPECTED_APP_ID}"
E2E_ANDROID_API="${E2E_ANDROID_API:-36}"
E2E_ANDROID_ABI="${E2E_ANDROID_ABI:-}"
# The image with the mail, camera and photo apps the journeys use.
E2E_ANDROID_TARGET="${E2E_ANDROID_TARGET:-google_apis_playstore}"
E2E_MAESTRO_VERSION="${E2E_MAESTRO_VERSION:-2.10.0}"
export E2E_ADB_SERVER_PORT="${E2E_ADB_SERVER_PORT:-${ANDROID_ADB_SERVER_PORT:-5037}}"
export ANDROID_ADB_SERVER_PORT="$E2E_ADB_SERVER_PORT"
E2E_APK="$E2E_WORK_DIR/sail-insight-e2e.apk"
E2E_BACKEND_OWNER_FILE="$E2E_WORK_DIR/backend.owner"
# Maestro state stays project-local by default. A custom home can provide
# existing .android/adbkey credentials for a direct device connection.
E2E_MAESTRO_HOME="${E2E_MAESTRO_HOME:-$E2E_WORK_DIR/maestro-home}"
export MAESTRO_OPTS="${MAESTRO_OPTS:-} -Duser.home=\"$E2E_MAESTRO_HOME\""
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
mkdir -p "$E2E_MAESTRO_HOME/.maestro"

log() { printf '[e2e] %s\n' "$*"; }
die() { printf '[e2e] ERROR: %s\n' "$*" >&2; exit 1; }
require_cmd() { command -v "$1" >/dev/null 2>&1 || die "Missing required command: $1"; }

[[ "$E2E_ADB_SERVER_PORT" =~ ^[0-9]{1,5}$ ]] || die "Invalid E2E_ADB_SERVER_PORT."
E2E_ADB_SERVER_PORT="$((10#$E2E_ADB_SERVER_PORT))"
(( E2E_ADB_SERVER_PORT >= 1 && E2E_ADB_SERVER_PORT <= 65535 )) || die "Invalid E2E_ADB_SERVER_PORT."
export ANDROID_ADB_SERVER_PORT="$E2E_ADB_SERVER_PORT"

# Host-side backend URL. Reject paths, remote
# hosts, credentials, query strings, and TLS rather than silently misrouting it.
if [[ "$E2E_BACKEND_URL" =~ ^http://(127\.0\.0\.1|localhost)(:([0-9]{1,5}))?/?$ ]]; then
  E2E_BACKEND_PORT="${BASH_REMATCH[3]:-80}"
  E2E_BACKEND_PORT="$((10#$E2E_BACKEND_PORT))"
  (( E2E_BACKEND_PORT >= 1 && E2E_BACKEND_PORT <= 65535 )) || die "Invalid backend port."
  E2E_BACKEND_URL="${E2E_BACKEND_URL%/}"
else
  die "E2E_BACKEND_URL must be a root http://127.0.0.1[:port] or http://localhost[:port] URL."
fi
# The app reaches the same host port through the emulator's host alias rather
# than adb reverse: a device-loopback tunnel would survive airplane mode, so
# offline journeys could never observe a real network failure.
E2E_APP_BACKEND_URL="http://10.0.2.2:$E2E_BACKEND_PORT"
export E2E_BACKEND_URL E2E_BACKEND_PORT E2E_APP_BACKEND_URL E2E_BACKEND_IMAGE E2E_COMPOSE_PROJECT E2E_BACKEND_SERVER_NAME
export E2E_ANDROID_API E2E_ANDROID_ABI E2E_ANDROID_TARGET E2E_MAESTRO_VERSION
mkdir -p "$E2E_WORK_DIR" "$E2E_ARTIFACTS_DIR"
# The run's account. android.sh sources this first, so all its steps share it.
run_id="${E2E_RUN_TOKEN:-local}"
export E2E_USERNAME="${E2E_USERNAME:-e2e${run_id:0:12}}"
export E2E_EMAIL="${E2E_EMAIL:-$E2E_USERNAME@example.test}"
export E2E_PASSWORD="${E2E_PASSWORD:-E2e-$(node -p 'require("crypto").randomBytes(12).toString("hex")')!Aa9}"

# Use only the exact socket approved at run start. Commands never fall back
# to the ambient Docker context (which may be changed between steps).
run_docker() (
  local daemon
  [[ -f "$E2E_WORK_DIR/docker.endpoint" ]] || die 'Missing run Docker endpoint.'
  daemon="$(<"$E2E_WORK_DIR/docker.endpoint")"
  [[ "$daemon" == unix:///* ]] || die 'Invalid run Docker endpoint.'
  unset DOCKER_CONTEXT DOCKER_HOST
  docker --host "$daemon" "$@"
)

compose() {
  run_docker compose --env-file /dev/null -p "$E2E_COMPOSE_PROJECT" -f "$ROOT_DIR/e2e/docker-compose.yml" "$@"
}

# Bound even a stuck adb client; unlike `adb wait-for-device`, polling cannot
# wait forever. Run in a subshell so its temporary traps never affect callers.
run_with_timeout() (
  local timeout="$1" pid deadline status
  shift
  deadline=$((SECONDS + timeout))
  "$@" & pid=$!
  trap 'kill -TERM "$pid" 2>/dev/null || true; kill -KILL "$pid" 2>/dev/null || true' EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  while kill -0 "$pid" 2>/dev/null; do
    if (( SECONDS >= deadline )); then return 124; fi
    sleep 0.1
  done
  if wait "$pid"; then status=0; else status=$?; fi
  trap - EXIT
  return "$status"
)

wait_http() {
  local url="$1" timeout="${2:-120}" deadline remaining
  deadline=$((SECONDS + timeout))
  while (( SECONDS < deadline )); do
    remaining=$((deadline - SECONDS))
    if curl -fsS --connect-timeout "$remaining" --max-time "$remaining" "$url" >/dev/null 2>&1; then return 0; fi
    (( SECONDS < deadline )) || break
    sleep 1
  done
  return 1
}

configure_android_serial() {
  require_avd "${E2E_ANDROID_SERIAL:-}"
  export ANDROID_SERIAL="$E2E_ANDROID_SERIAL"
}

wait_android_device() {
  local timeout="${1:-120}" process="${2:-}" deadline remaining probe
  [[ -n "${E2E_ANDROID_SERIAL:-}" ]] || die "No Android device selected."
  deadline=$((SECONDS + timeout))
  while (( SECONDS < deadline )); do
    [[ -z "$process" || ! -f "$E2E_WORK_DIR/process-$process/exited" ]] || return 1
    remaining=$((deadline - SECONDS)); probe="$remaining"
    (( probe <= 5 )) || probe=5
    if [[ "$(run_with_timeout "$probe" adb -s "$E2E_ANDROID_SERIAL" get-state 2>/dev/null)" == "device" ]]; then return 0; fi
    (( SECONDS < deadline )) || break
    sleep 1
  done
  return 1
}

wait_android_boot() {
  local timeout="${1:-240}" process="${2:-}" deadline remaining probe
  deadline=$((SECONDS + timeout))
  while (( SECONDS < deadline )); do
    [[ -z "$process" || ! -f "$E2E_WORK_DIR/process-$process/exited" ]] || return 1
    remaining=$((deadline - SECONDS)); probe="$remaining"
    (( probe <= 5 )) || probe=5
    if [[ "$(run_with_timeout "$probe" adb -s "$E2E_ANDROID_SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == "1" ]]; then return 0; fi
    (( SECONDS < deadline )) || break
    sleep 1
  done
  return 1
}

owned_process_status() {
  node "$ROOT_DIR/e2e/owned-process.cjs" status "$E2E_WORK_DIR/process-$1" 2>/dev/null
}

start_owned_process() {
  local name="$1" logfile="$2" dir="$E2E_WORK_DIR/process-$1"
  shift 2
  mkdir -m 700 "$dir" || die "Process slot already used: $name."
  nohup node "$ROOT_DIR/e2e/owned-process.cjs" serve "$dir" "$@" </dev/null >"$logfile" 2>&1 &
  for _ in {1..50}; do
    owned_process_status "$name" && return 0
    [[ ! -f "$dir/exited" ]] || break
    sleep 0.1
  done
  die "Could not start owned $name; see $logfile."
}

stop_owned_process() {
  local name="$1" dir="$E2E_WORK_DIR/process-$1"
  [[ -d "$dir" && ! -f "$dir/exited" ]] || return 0
  node "$ROOT_DIR/e2e/owned-process.cjs" stop "$dir" 2>/dev/null || [[ -f "$dir/exited" ]] || {
    log "Cannot contact $name supervisor; no process was signaled by cleanup." >&2
    return 1
  }
  for _ in {1..60}; do [[ ! -f "$dir/exited" ]] || return 0; sleep 0.1; done
  log "Owned $name did not stop." >&2
  return 1
}

maestro_device_args() {
  require_avd "$E2E_ANDROID_SERIAL"
  MAESTRO_DEVICE_ARGS=(--device "$E2E_ANDROID_SERIAL")
  if [[ "$E2E_ADB_SERVER_PORT" != 5037 ]]; then
    # Maestro 2.10.0 ignores the ADB server port during device discovery.
    # Its --port is a direct adbd endpoint, NOT the ADB server port. Connect
    # only to the verified owned emulator: console port + 1, on loopback.
    local console_port="${E2E_ANDROID_SERIAL#emulator-}"
    (( console_port >= 5554 && console_port <= 5682 && console_port % 2 == 0 )) || die 'Invalid owned emulator console port.'
    # Direct Dadb connections have a TCP identity, not emulator-N. Do not pass
    # the server serial to --device; platform filtering excludes unrelated iOS.
    MAESTRO_DEVICE_ARGS=(--platform android --host 127.0.0.1 --port "$((console_port + 1))")
    # Without the ADB server's key, adbd shows an authorization prompt and the
    # direct Maestro session waits forever. Fail before Maestro starts.
    [[ -s "$E2E_MAESTRO_HOME/.android/adbkey" ]] ||
      die "Direct Maestro connection needs \$E2E_MAESTRO_HOME/.android/adbkey for ADB server port $E2E_ADB_SERVER_PORT (see e2e/README.md)."
  fi
}

detect_android_abi() {
  local abi="${E2E_ANDROID_ABI:-}"
  if [[ -z "$abi" ]]; then
    case "$(uname -m)" in
      arm64|aarch64) abi=arm64-v8a ;;
      x86_64) abi=x86_64 ;;
      *) die 'Unsupported emulator host ABI; select arm64-v8a or x86_64 explicitly.' ;;
    esac
  fi
  case "$abi" in
    arm64-v8a|x86_64) printf '%s\n' "$abi" ;;
    *) die 'E2E_ANDROID_ABI must be arm64-v8a or x86_64.' ;;
  esac
}

# shellcheck source=e2e/owner.sh
source "$ROOT_DIR/e2e/owner.sh"
