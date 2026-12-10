#!/usr/bin/env bash
set -euo pipefail
# No serial or project supplied by the caller is ever used.
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
mode="${1:-journeys}"
case "$mode" in journeys|regatta) ;; *) echo "Usage: e2e/android.sh [journeys|regatta]" >&2; exit 2 ;; esac
for key in E2E_ANDROID_SERIAL ANDROID_SERIAL E2E_REGATTA_SERIAL_B E2E_COMPOSE_PROJECT E2E_BACKEND_URL E2E_APK E2E_WORK_DIR E2E_BACKEND_SERVER_NAME E2E_APP_ID E2E_MAESTRO_ADB_HOST E2E_MAESTRO_ADB_PORT E2E_REUSE_INSTALLED_APP E2E_SKIP_APP_BUILD E2E_USE_EXISTING_BACKEND E2E_ALLOW_EXISTING_METRO E2E_INCLUDE_TAGS E2E_EXCLUDE_TAGS; do
  [[ -z "${!key:-}" ]] || { echo "Refusing external override: $key" >&2; exit 2; }
done
if [[ "${E2E_DIAGNOSTICS_TEST:-0}" == 1 ]]; then
  [[ "$mode" == journeys && -n "${E2E_FLOWS:-}" && -x "$ROOT_DIR/e2e/check-local-diagnostics.sh" ]] || {
    echo 'Diagnostics run requires the diagnostics test branch, selected flows, and journeys mode.' >&2; exit 2;
  }
elif [[ -n "${E2E_FLOWS:-}" || "${E2E_DIAGNOSTICS_TEST:-0}" != 0 ]]; then
  echo 'Ordinary full suite does not accept a subset.' >&2; exit 2
fi
# Ownership checks need process inspection. Fail before creating a run or building.
ps -ww -p "$$" -o args= >/dev/null || {
  echo 'Process inspection is denied. Use an approved session/profile that permits ps for run-owned processes before retrying.' >&2
  exit 1
}
umask 077
mkdir -p "$ROOT_DIR/e2e/work" "$ROOT_DIR/e2e/artifacts"
E2E_RUN_TOKEN="$(node -p 'require("crypto").randomBytes(12).toString("hex")')"
E2E_WORK_DIR="$(mktemp -d "$ROOT_DIR/e2e/work/run.XXXXXXXX")"
export E2E_RUN_TOKEN E2E_WORK_DIR
export E2E_ARTIFACTS_DIR="$ROOT_DIR/e2e/artifacts/$mode-$E2E_RUN_TOKEN"
export E2E_COMPOSE_PROJECT="sail-e2e-$E2E_RUN_TOKEN" E2E_BACKEND_SERVER_NAME="sail-e2e-$E2E_RUN_TOKEN"
export E2E_BACKEND_URL="http://127.0.0.1:8888"
printf '%s\n' "$E2E_RUN_TOKEN" >"$E2E_WORK_DIR/run.owner"
printf '%s\n' "$E2E_BACKEND_URL" >"$E2E_WORK_DIR/backend.url"
# shellcheck source=e2e/lib.sh
source "$ROOT_DIR/e2e/lib.sh"
require_run
log "Using local ADB server port $E2E_ADB_SERVER_PORT"
E2E_ANDROID_ABI="$(detect_android_abi)"
export E2E_ANDROID_ABI
echo "Results: $E2E_ARTIFACTS_DIR"
cleanup_on_exit() {
  local status=$?
  trap - EXIT
  "$ROOT_DIR/e2e/cleanup.sh" || { echo "Cleanup incomplete: inspect $E2E_WORK_DIR" >&2; (( status != 0 )) || status=1; }
  exit "$status"
}
trap cleanup_on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
"$ROOT_DIR/e2e/prepare.sh"
"$ROOT_DIR/e2e/start-emulator.sh" a
E2E_ANDROID_SERIAL="$(<"$E2E_WORK_DIR/android-a.serial")"
export E2E_ANDROID_SERIAL ANDROID_SERIAL="$E2E_ANDROID_SERIAL"
if [[ "$mode" == journeys ]]; then
  "$ROOT_DIR/e2e/run-on-device.sh"
else
  "$ROOT_DIR/e2e/regatta.sh"
fi
