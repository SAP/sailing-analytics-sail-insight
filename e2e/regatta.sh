#!/usr/bin/env bash
# Two-device regatta E2E: device A (organizer, also sails) creates the event,
# places the marks, starts R1 and tracks; device B (sailor without account)
# joins through the organizer's invitation link and tracks. Both sail R1 with
# simulated GPS; the result is checked in the app and on the server.
#
# Needs the backend, Metro and device A like run-on-device.sh. Device B is
# the run's phone "z" (android.sh).
set -euo pipefail
# shellcheck source=e2e/lib.sh
source "$(cd "$(dirname "$0")" && pwd)/lib.sh"
require_cmd adb
require_cmd node
configure_android_serial
serial_a="$E2E_ANDROID_SERIAL"
art="$E2E_ARTIFACTS_DIR"
mkdir -p "$art/a" "$art/b"

export MAESTRO_REGATTA_NAME="Regatta $E2E_USERNAME"

# --- device B -------------------------------------------------------------
require_backend
serial_b="$(<"$E2E_WORK_DIR/android-z.serial")"
[[ "$serial_a" != "$serial_b" ]] || die "Regatta requires two distinct emulators."
for serial in "$serial_a" "$serial_b"; do
  require_avd "$serial"
  verify_apk "$E2E_APK"
  adb -s "$serial" install -r "$E2E_APK"
  require_installed_app "$serial"
done
log "Regatta: $serial_a (organizer) and $serial_b (sailor)."

run_on() { # serial artifacts-dir flow...
  local serial="$1" dir="$2"; shift 2
  E2E_ANDROID_SERIAL="$serial" E2E_ARTIFACTS_DIR="$dir" \
    E2E_REUSE_INSTALLED_APP=1 "$ROOT_DIR/e2e/run-on-device.sh" "$@"
}

# --- the regatta ------------------------------------------------------------
# Both phones wait south of the start line until they sail.
node "$ROOT_DIR/e2e/regatta.cjs" hold "$serial_a" "$serial_b" &
hold_pid=$!
trap 'kill "$hold_pid" 2>/dev/null || true' EXIT
run_on "$serial_a" "$art/a/setup" "$ROOT_DIR/.maestro/regatta/organizer-setup.yaml"
# The organizer's phone now shows the QR code: read it like the sailor's camera would.
MAESTRO_INVITE_LINK="$(adb -s "$serial_a" exec-out screencap -p | node "$ROOT_DIR/e2e/regatta.cjs" invite)"
export MAESTRO_INVITE_LINK
run_on "$serial_b" "$art/b/join" "$ROOT_DIR/.maestro/regatta/sailor-join.yaml"

# Both boats sail R1 at the same time through the emulators' own GPS (real time,
# one fix per second). A is faster and must win.
kill "$hold_pid" 2>/dev/null || true
wait "$hold_pid" 2>/dev/null || true
trap - EXIT
node "$ROOT_DIR/e2e/regatta.cjs" sail "$serial_a:12" "$serial_b:8" || die "Sailing R1 failed."

node "$ROOT_DIR/e2e/regatta.cjs" verify "$MAESTRO_REGATTA_NAME" | tee "$art/server-result.json"
# This known bug needs two boats. Only its own failure lets the regatta go on.
if ! run_on "$serial_a" "$art/a/known-bug" "$ROOT_DIR/.maestro/regatta/known-bug-leaderboard-lists-all-boats.yaml"; then
  grep -qF 'Assertion is false: ".*Guest Boat.*" is visible' "$art/a/known-bug/maestro-junit.xml" || die 'The known-bug check failed for another reason.'
  echo "${GITHUB_ACTIONS:+::error::}Known-bug check failed (leaderboard right after a rank refresh lists only the own boat); see its JUnit."
fi
run_on "$serial_a" "$art/a/results" "$ROOT_DIR/.maestro/regatta/results.yaml"
require_avd "$serial_b"
adb -s "$serial_b" shell am start -n "$E2E_APP_ID/.MainActivity" >/dev/null
run_on "$serial_b" "$art/b/stop" "$ROOT_DIR/.maestro/subflows/stop-tracking.yaml"
log "Regatta passed."
