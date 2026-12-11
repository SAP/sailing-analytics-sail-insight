#!/usr/bin/env bash
# Two-device regatta E2E: device A (organizer, also sails) creates the event,
# places the marks, starts R1 and tracks; device B (sailor without account)
# joins through the organizer's invitation link and tracks. Both sail R1 with
# simulated GPS; the result is checked in the app and on the server.
#
# Needs the backend, Metro and device A like run-on-device.sh. Device B is
# always a second fresh emulator created for this run.
set -euo pipefail
# shellcheck source=e2e/lib.sh
source "$(cd "$(dirname "$0")" && pwd)/lib.sh"
require_cmd adb
require_cmd node
configure_android_serial
[[ -n "${E2E_ANDROID_SERIAL:-}" ]] || die "Device A missing. Run ./e2e/start-emulator.sh first."
serial_a="$E2E_ANDROID_SERIAL"
art="$E2E_ARTIFACTS_DIR/regatta"
mkdir -p "$art/a" "$art/b"

run_id="${GITHUB_RUN_ID:-$(date +%s)$$}${GITHUB_RUN_ATTEMPT:-0}"
run_id="${run_id//[^0-9A-Za-z]/}"
export E2E_USERNAME="${E2E_USERNAME:-e2e${run_id}}"
export E2E_EMAIL="${E2E_EMAIL:-${E2E_USERNAME}@example.test}"
export E2E_PASSWORD="${E2E_PASSWORD:-E2e-${run_id}!Aa9qZ}"
export MAESTRO_REGATTA_NAME="Regatta ${run_id}"

# --- device B -------------------------------------------------------------
require_backend
# The optional fixed port belongs to device A; let B find a free one.
E2E_EMULATOR_PORT= "$ROOT_DIR/e2e/start-emulator.sh" b
serial_b="$(<"$E2E_WORK_DIR/android-b.serial")"
[[ "$serial_a" != "$serial_b" ]] || die "Regatta requires two distinct emulators."
for serial in "$serial_a" "$serial_b"; do
  require_avd "$serial"
  verify_apk "$E2E_APK"
  adb -s "$serial" install -r "$E2E_APK"
  require_installed_app "$serial"
done
log "Regatta: $serial_a (organizer) and $serial_b (sailor)."

# Two emulators on one host are slow; give Maestro's on-device driver time to start.
export MAESTRO_DRIVER_STARTUP_TIMEOUT="${MAESTRO_DRIVER_STARTUP_TIMEOUT:-180000}"

run_on() { # serial artifacts-dir flow...
  local serial="$1" dir="$2"; shift 2
  E2E_ANDROID_SERIAL="$serial" E2E_ARTIFACTS_DIR="$dir" \
    E2E_REUSE_INSTALLED_APP=1 E2E_FLOWS="$*" "$ROOT_DIR/e2e/run-on-device.sh"
}

# --- the regatta ------------------------------------------------------------
# Both phones wait south of the start line until they sail.
node "$ROOT_DIR/e2e/regatta.cjs" hold "$serial_a" "$serial_b" &
hold_pid=$!
trap 'kill "$hold_pid" 2>/dev/null || true' EXIT
run_on "$serial_a" "$art/a/register" "$ROOT_DIR/.maestro/auth-register-login.yaml"
run_on "$serial_a" "$art/a/setup" "$ROOT_DIR/.maestro/regatta/organizer-setup.yaml"
MAESTRO_INVITE_LINK="$(node "$ROOT_DIR/e2e/regatta.cjs" invite "$MAESTRO_REGATTA_NAME")"
export MAESTRO_INVITE_LINK
run_on "$serial_b" "$art/b/join" "$ROOT_DIR/.maestro/regatta/sailor-join.yaml"

# Both boats sail R1 at the same time through the emulators' own GPS (real time,
# one fix per second). A is faster and must win.
kill "$hold_pid" 2>/dev/null || true
wait "$hold_pid" 2>/dev/null || true
trap - EXIT
node "$ROOT_DIR/e2e/regatta.cjs" sail "$serial_a:9" "$serial_b:6" || die "Sailing R1 failed."

E2E_REGATTA_WINNER="Organizer Boat" node "$ROOT_DIR/e2e/regatta.cjs" verify "$MAESTRO_REGATTA_NAME" | tee "$art/server-result.json"
if [[ "${E2E_REGATTA_EDGE_CASES:-0}" == 1 ]]; then
  # Opt-in edge case; a failure is reported but does not fail the regatta.
  run_on "$serial_a" "$art/a/edge-leaderboard" "$ROOT_DIR/.maestro/regatta-edge/leaderboard-lists-all-boats.yaml" ||
    log "Edge case failed: leaderboard opened right after a rank refresh lists only the own boat (known, fix/tracking-state)."
fi
run_on "$serial_a" "$art/a/results" "$ROOT_DIR/.maestro/regatta/results.yaml"
require_avd "$serial_b"
adb -s "$serial_b" shell am start -n "$E2E_APP_ID/.MainActivity" >/dev/null
run_on "$serial_b" "$art/b/stop" "$ROOT_DIR/.maestro/subflows/stop-tracking.yaml"
log "Regatta passed."
