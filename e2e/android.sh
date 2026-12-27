#!/usr/bin/env bash
set -euo pipefail
# No serial or project supplied by the caller is ever used.
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
mode="${1:-journeys}"
usage() { echo "Usage: e2e/android.sh [smoke|journeys|account|boats|events|course|sailor|known-bugs|regatta|flows FLOW...]" >&2; exit 2; }
case "$mode" in
  smoke|journeys|account|boats|events|course|sailor|known-bugs|regatta) (( $# <= 1 )) || usage ;;
  flows) shift; (( $# > 0 )) || usage ;;
  *) usage ;;
esac
for key in E2E_ANDROID_SERIAL ANDROID_SERIAL E2E_REGATTA_SERIAL_B E2E_COMPOSE_PROJECT E2E_BACKEND_URL E2E_APK E2E_WORK_DIR E2E_BACKEND_SERVER_NAME E2E_APP_ID E2E_MAESTRO_ADB_HOST E2E_MAESTRO_ADB_PORT E2E_REUSE_INSTALLED_APP E2E_SKIP_APP_BUILD E2E_USE_EXISTING_BACKEND E2E_ALLOW_EXISTING_METRO E2E_FLOWS; do
  [[ -z "${!key:-}" ]] || { echo "Refusing external override: $key" >&2; exit 2; }
done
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
# Runs a command in the background in a process group of its own, so that all of it can
# be stopped: Ctrl+C does not reach background commands.
pids=()
background() {
  set -m
  "$@" </dev/null &
  set +m
  pids+=($!)
}
cleanup_on_exit() {
  local status=$? pid
  trap - EXIT
  for pid in ${pids[@]+"${pids[@]}"}; do kill -TERM -- "-$pid" 2>/dev/null || true; done
  wait
  "$ROOT_DIR/e2e/cleanup.sh" || { echo "Cleanup incomplete: inspect $E2E_WORK_DIR" >&2; (( status != 0 )) || status=1; }
  exit "$status"
}
trap cleanup_on_exit EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
require_cmd adb
run_with_timeout 5 adb devices || die "Cannot reach local ADB server on port $E2E_ADB_SERVER_PORT."
"$ROOT_DIR/e2e/prepare.sh"
# The app is bundled while the phone boots.
background "$ROOT_DIR/e2e/start-metro.sh"
"$ROOT_DIR/e2e/start-emulator.sh" a
wait "${pids[0]}"
E2E_ANDROID_SERIAL="$(<"$E2E_WORK_DIR/android-a.serial")"
export E2E_ANDROID_SERIAL ANDROID_SERIAL="$E2E_ANDROID_SERIAL"
run_flows() {
  local status=0 target
  for target in "$@"; do
    E2E_ARTIFACTS_DIR="$E2E_ARTIFACTS_DIR/$(basename "$target" .yaml)" E2E_REUSE_INSTALLED_APP=1 E2E_FLOWS="$target" "$ROOT_DIR/e2e/run-on-device.sh" || status=1
  done
  return "$status"
}
# Every flow uses the account which register-account.yaml registers.
run_registered() {
  E2E_ARTIFACTS_DIR="$E2E_ARTIFACTS_DIR/register" E2E_FLOWS="$ROOT_DIR/.maestro/register-account.yaml" "$ROOT_DIR/e2e/run-on-device.sh" || return 1
  run_flows "$@"
}
case "$mode" in
  smoke) E2E_FLOWS="$ROOT_DIR/.maestro/account/auth-login-validation.yaml" "$ROOT_DIR/e2e/run-on-device.sh" ;;
  # Each area has a phone and an account of its own. The server accepts one registration a
  # minute, so the phones start apart; account, which registers again later, starts last.
  journeys)
    "$ROOT_DIR/e2e/install-maestro.sh"
    for area in a:course b:events c:sailor d:boats e:account; do
      slot="${area%%:*}" area="${area#*:}"
      if [[ "$slot" != a ]]; then
        sleep 45
        E2E_EMULATOR_PORT='' "$ROOT_DIR/e2e/start-emulator.sh" "$slot"
      fi
      E2E_ANDROID_SERIAL="$(<"$E2E_WORK_DIR/android-$slot.serial")" E2E_ARTIFACTS_DIR="$E2E_ARTIFACTS_DIR/$area" \
        E2E_USERNAME="$E2E_USERNAME$slot" E2E_EMAIL="$slot$E2E_EMAIL" background run_registered "$ROOT_DIR/.maestro/$area"
    done
    status=0
    for pid in "${pids[@]}"; do wait "$pid" || status=1; done
    exit "$status"
    ;;
  account|boats|events|course|sailor|known-bugs) run_registered "$ROOT_DIR/.maestro/$mode" ;;
  flows)
    status=0
    run_registered "$@" || status=1
    # In a terminal, keep the app running: edit, press Enter, and the flows run again.
    while [[ -t 0 ]] && read -rp "Enter: run again, Ctrl+D: stop " _; do
      status=0
      run_flows "$@" || status=1
    done
    exit "$status"
    ;;
  regatta) "$ROOT_DIR/e2e/regatta.sh" ;;
esac
