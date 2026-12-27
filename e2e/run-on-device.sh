#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=e2e/lib.sh
source "$(cd "$(dirname "$0")" && pwd)/lib.sh"
(( $# > 0 )) || die "Usage: run-on-device.sh FLOW_OR_DIRECTORY..."
trap 'exit 130' INT
trap 'exit 143' TERM
require_cmd adb
require_cmd curl
require_backend
configure_android_serial
verify_apk "$E2E_APK"
wait_http "$E2E_BACKEND_URL/gwt/status" 30 || die "Backend is not healthy before device test."

export PATH="$E2E_WORK_DIR/maestro/bin:$PATH"
export MAESTRO_DISABLE_UPDATE_CHECK=true
export MAESTRO_CLI_NO_ANALYTICS=true
# The default of 15 s is too short on a busy host.
export MAESTRO_DRIVER_STARTUP_TIMEOUT=180000
"$ROOT_DIR/e2e/install-maestro.sh"
"$ROOT_DIR/e2e/start-metro.sh"

wait_android_device "${E2E_DEVICE_WAIT_SECONDS:-120}" || die "Selected Android device $E2E_ANDROID_SERIAL did not become ready."
require_avd "$E2E_ANDROID_SERIAL"
# Only Metro is tunnelled. The backend is reached via 10.0.2.2 (see lib.sh).
adb -s "$E2E_ANDROID_SERIAL" reverse tcp:8081 tcp:8081
if [[ "${E2E_REUSE_INSTALLED_APP:-0}" != "1" ]]; then
  adb -s "$E2E_ANDROID_SERIAL" install -r "$E2E_APK"
fi
require_installed_app "$E2E_ANDROID_SERIAL"

maestro_device_args
log "Running E2E flows ($*) as $E2E_USERNAME on Android $(adb -s "$E2E_ANDROID_SERIAL" shell getprop ro.build.version.sdk | tr -d '\r')"
set +e
# Device/endpoint options belong to Maestro's root command.
(cd "$ROOT_DIR" && maestro "${MAESTRO_DEVICE_ARGS[@]}" test \
  -e APP_ID="$E2E_APP_ID" \
  -e E2E_USERNAME="$E2E_USERNAME" \
  -e E2E_EMAIL="$E2E_EMAIL" \
  -e E2E_PASSWORD="$E2E_PASSWORD" \
  -e E2E_BACKEND_URL="$E2E_BACKEND_URL" \
  -e E2E_APP_BACKEND_URL="$E2E_APP_BACKEND_URL" \
  --debug-output "$E2E_ARTIFACTS_DIR/maestro-debug" \
  --test-output-dir "$E2E_ARTIFACTS_DIR/maestro-results" \
  --format junit \
  --output "$E2E_ARTIFACTS_DIR/maestro-junit.xml" \
  "$@")
status=$?
set -e
# CI uploads this report: a failure message must not show a link (invitations) or the password.
if [[ -f "$E2E_ARTIFACTS_DIR/maestro-junit.xml" ]]; then
  perl -pi -e 's{[a-z]+://[^\s<"]+}{(link)}gi; s/\Q$ENV{E2E_PASSWORD}\E/(password)/g' "$E2E_ARTIFACTS_DIR/maestro-junit.xml"
fi
adb -s "$E2E_ANDROID_SERIAL" logcat -d >"$E2E_ARTIFACTS_DIR/android-logcat.txt" 2>&1 || true
adb -s "$E2E_ANDROID_SERIAL" shell dumpsys package "$E2E_APP_ID" >"$E2E_ARTIFACTS_DIR/app-package.txt" 2>&1 || true
if (( status != 0 )); then
  adb -s "$E2E_ANDROID_SERIAL" exec-out screencap -p >"$E2E_ARTIFACTS_DIR/failure.png" 2>/dev/null || true
  exit "$status"
fi
adb -s "$E2E_ANDROID_SERIAL" exec-out screencap -p >"$E2E_ARTIFACTS_DIR/success.png" 2>/dev/null || true
log "E2E flows passed."
