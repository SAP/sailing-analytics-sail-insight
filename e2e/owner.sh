#!/usr/bin/env bash
# Sourced by lib.sh. A run owns an empty mktemp directory, its named processes,
# and exactly one new Compose project. Never choose an existing backend/device.
require_run() {
  [[ "${E2E_RUN_TOKEN:-}" =~ ^[0-9a-f]{24}$ && -f "$E2E_WORK_DIR/run.owner" ]] || die 'Start a fresh run with e2e/android.sh.'
  [[ "$(<"$E2E_WORK_DIR/run.owner")" == "$E2E_RUN_TOKEN" ]] || die 'Wrong run directory.'
  [[ "$E2E_COMPOSE_PROJECT" == "sail-e2e-$E2E_RUN_TOKEN" && "$E2E_BACKEND_SERVER_NAME" == "$E2E_COMPOSE_PROJECT" ]] || die 'Foreign Compose project.'
  [[ "$E2E_BACKEND_URL" == "$(<"$E2E_WORK_DIR/backend.url")" ]] || die 'Foreign backend URL.'
  [[ "$E2E_USE_EXISTING_BACKEND" == 0 ]] || die 'Reusing a backend is forbidden.'
  [[ "${E2E_ALLOW_EXISTING_METRO:-0}" == 0 ]] || die 'External Metro not allowed.'
  [[ -z "${ADB_SERVER_SOCKET:-}${ANDROID_ADB_SERVER_ADDRESS:-}${E2E_MAESTRO_ADB_HOST:-}${E2E_MAESTRO_ADB_PORT:-}" ]] || die 'Custom adb hosts/sockets not allowed; use E2E_ADB_SERVER_PORT for a local server.'
  [[ "$E2E_APP_ID" == "$E2E_EXPECTED_APP_ID" ]] || die 'Foreign app ID.'
  export ANDROID_AVD_HOME="$E2E_WORK_DIR/avd"
}
require_avd() {
  local serial="$1" slot name reported
  require_run
  [[ "$serial" =~ ^emulator-[0-9]{4}$ && -f "$E2E_WORK_DIR/$serial.owner" ]] || die 'Not a run-owned emulator.'
  slot="$(<"$E2E_WORK_DIR/$serial.owner")"
  [[ "$slot" == a || "$slot" == b ]] || die 'Bad AVD receipt.'
  name="sail-$E2E_RUN_TOKEN-$slot"
  [[ -f "$ANDROID_AVD_HOME/$name.ini" ]] || die 'Disposable AVD is missing from this run.'
  owned_process_status "emulator-$slot" || die 'Run-owned emulator supervisor has no live child.'
  # The emulator sets androidboot.qemu.avd_name at launch; Android exposes it
  # as a read-only boot property on the same ADB transport used for install.
  reported="$(run_with_timeout 5 adb -s "$serial" shell getprop ro.boot.qemu.avd_name | tr -d '\r')" || die 'Cannot verify emulator identity.'
  [[ "$reported" == "$name" ]] || die 'Unexpected AVD boot identity; refusing to mutate the emulator.'
}
require_backend() {
  local cid service
  require_run
  [[ -f "$E2E_BACKEND_OWNER_FILE" ]] || die 'No owned backend.'
  cid="$(<"$E2E_BACKEND_OWNER_FILE")"
  [[ "$cid" =~ ^[0-9a-f]{12,64}$ ]] || die 'Invalid backend receipt.'
  service="$(compose ps -q sailing-analytics)" || die 'Cannot verify Compose ownership.'
  [[ "$service" == "$cid" && "$(compose port sailing-analytics 8888)" == "127.0.0.1:$E2E_BACKEND_PORT" ]] || die 'Backend container or port is not owned by this run.'
}

verify_apk() {
  local apk="$1" sdk_root="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}" badging package_id abi entries
  [[ -s "$apk" && ! -L "$apk" ]] || die "Missing fresh devDebug APK: $apk"
  [[ -n "$sdk_root" && -x "$sdk_root/build-tools/36.0.0/aapt" ]] || die 'Android build-tools 36.0.0 aapt required.'
  badging="$("$sdk_root/build-tools/36.0.0/aapt" dump badging "$apk")" || die 'Could not read APK manifest.'
  package_id="$(printf '%s\n' "$badging" | sed -n "s/^package: name='\([^']*\)'.*/\1/p")"
  [[ "$package_id" == "$E2E_EXPECTED_APP_ID" ]] || die 'Unexpected devDebug APK package.'
  abi="$(detect_android_abi)"
  entries="$("$sdk_root/build-tools/36.0.0/aapt" list "$apk")" || die 'Could not list APK archive.'
  if ! awk -F / -v abi="$abi" '$1=="lib" && $2==abi && NF==3 && $3~/^lib.+\.so$/ {found=1} END {exit !found}' <<<"$entries"; then
    die "devDebug APK has no native libraries for $abi."
  fi
}

require_installed_app() {
  local installed
  require_avd "$1"
  installed="$(adb -s "$1" shell pm path "$E2E_APP_ID" | tr -d '\r')" || die 'Expected package is not installed.'
  [[ "$installed" == package:* ]] || die 'Expected package is not installed.'
}
