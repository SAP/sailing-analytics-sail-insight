#!/usr/bin/env bash
# Runs the named areas on up to five phones at the same time (the regatta needs one more).
set -euo pipefail
# No serial or project supplied by the caller is ever used.
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
# Longest first: a phone that is done takes the next area.
journeys=(course races tracking events joining marks registration boats competitors account)
all=("${journeys[@]}" known-bugs-course known-bugs-tracking known-bugs-other regatta)
usage() { echo "Usage: e2e/android.sh [AREA...] | flows FLOW...   Areas: ${all[*]} (default: ${journeys[*]})" >&2; exit 2; }
flows=()
if [[ "${1:-}" == flows ]]; then
  (( $# > 1 )) || usage
  flows=("${@:2}")
  set -- flows
else
  (( $# > 0 )) || set -- "${journeys[@]}"
  (( $# <= ${#all[@]} )) || usage
  for area; do [[ " ${all[*]} " == *" $area "* ]] || usage; done
fi
for key in E2E_ANDROID_SERIAL ANDROID_SERIAL E2E_REGATTA_SERIAL_B E2E_COMPOSE_PROJECT E2E_BACKEND_URL E2E_APK E2E_WORK_DIR E2E_BACKEND_SERVER_NAME E2E_APP_ID E2E_MAESTRO_ADB_HOST E2E_MAESTRO_ADB_PORT E2E_REUSE_INSTALLED_APP E2E_SKIP_APP_BUILD E2E_USE_EXISTING_BACKEND E2E_ALLOW_EXISTING_METRO E2E_FLOWS; do
  [[ -z "${!key:-}" ]] || { echo "Refusing external override: $key" >&2; exit 2; }
done
umask 077
mkdir -p "$ROOT_DIR/e2e/work" "$ROOT_DIR/e2e/artifacts"
E2E_RUN_TOKEN="$(node -p 'require("crypto").randomBytes(12).toString("hex")')"
E2E_WORK_DIR="$(mktemp -d "$ROOT_DIR/e2e/work/run.XXXXXXXX")"
export E2E_RUN_TOKEN E2E_WORK_DIR
export E2E_ARTIFACTS_DIR="$ROOT_DIR/e2e/artifacts/run-$E2E_RUN_TOKEN"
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
# shellcheck disable=SC2329 # called by the trap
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

# The phones start while the app is bundled.
slots=(a b c d e)
phones=$(( $# < 5 ? $# : 5 ))
for ((i = 0; i < phones; i++)); do
  background "$ROOT_DIR/e2e/start-emulator.sh" "${slots[i]}"
  if [[ -n "${E2E_EMULATOR_PORT:-}" ]]; then # an optional fixed port is for the first phone
    wait "${pids[0]}" || die 'The emulator is not ready.'
    pids=()
    export E2E_EMULATOR_PORT=''
  fi
done
[[ " $* " != *" regatta "* ]] || background "$ROOT_DIR/e2e/start-emulator.sh" z
background "$ROOT_DIR/e2e/install-maestro.sh"
"$ROOT_DIR/e2e/start-metro.sh"
for pid in "${pids[@]}"; do wait "$pid" || die 'Maestro or an emulator is not ready.'; done
pids=()

run_area() { # area phone number
  E2E_ANDROID_SERIAL="$(<"$E2E_WORK_DIR/android-$2.serial")"
  export E2E_ANDROID_SERIAL ANDROID_SERIAL="$E2E_ANDROID_SERIAL" E2E_ARTIFACTS_DIR="$E2E_ARTIFACTS_DIR/$1"
  # The area's account. The server accepts one registration a minute from an address, so
  # each comes from its own; registering in the app is tested by the journeys in registration.
  export E2E_USERNAME="$E2E_USERNAME$3" E2E_EMAIL="$3$E2E_EMAIL"
  curl -fsS -o /dev/null -G -X POST -H "X-Forwarded-For: 10.0.0.$3" --data-urlencode "username=$E2E_USERNAME" \
    --data-urlencode "password=$E2E_PASSWORD" --data-urlencode "email=$E2E_EMAIL" "$E2E_BACKEND_URL/security/api/restsecurity/create_user" || die "No account for $1."
  # Nothing of the area before on this phone.
  adb -s "$E2E_ANDROID_SERIAL" uninstall "$E2E_APP_ID" >/dev/null 2>&1 || true
  case "$1" in
    regatta) "$ROOT_DIR/e2e/regatta.sh" ;;
    flows) "$ROOT_DIR/e2e/run-on-device.sh" "${flows[@]}" ;;
    *) "$ROOT_DIR/e2e/run-on-device.sh" "$ROOT_DIR/.maestro/$1" ;;
  esac
}
if [[ "$1" == flows ]]; then
  status=0
  run_area flows a 0 || status=1
  # In a terminal, keep the app running: edit, press Enter, and the flows run again.
  while [[ -t 0 ]] && read -rp "Enter: run again, Ctrl+D: stop " _; do
    status=0
    E2E_REUSE_INSTALLED_APP=1 "$ROOT_DIR/e2e/run-on-device.sh" "${flows[@]}" || status=1
  done
  exit "$status"
fi
areas=("$@")
# shellcheck disable=SC2329 # run in the background
run_phone() { # phone number: takes the next area until none is left
  local i status=0
  for ((i = 0; i < ${#areas[@]}; i++)); do
    if ! mkdir "$E2E_WORK_DIR/area-$i" 2>/dev/null; then # taken by another phone
      [[ -d "$E2E_WORK_DIR/area-$i" ]] || return 1
      continue
    fi
    if ( run_area "${areas[i]}" "${slots[$1]}" "$i" ); then log "${areas[i]}: passed"; else log "${areas[i]}: FAILED"; status=1; fi
  done
  return "$status"
}
for ((i = 0; i < phones; i++)); do background run_phone "$i"; done
status=0
for pid in "${pids[@]}"; do wait "$pid" || status=1; done
exit "$status"
