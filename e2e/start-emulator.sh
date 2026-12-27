#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=e2e/lib.sh
source "$(cd "$(dirname "$0")" && pwd)/lib.sh"
require_run
require_cmd adb
slot="${1:-a}"
[[ "$slot" == [a-ez] ]] || die 'Unknown emulator slot.'
process="emulator-$slot"
[[ ! -e "$E2E_WORK_DIR/process-$process" ]] || die 'AVD slot already used.'
# One phone at a time looks for SDK packages and a free port, until adb lists it.
lock="$E2E_WORK_DIR/emulator.lock"
until mkdir "$lock" 2>/dev/null; do sleep 0.5; done
unlock() { [[ -z "$lock" ]] || rmdir "$lock"; lock=''; }
trap unlock EXIT
sdk_root="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
[[ -n "$sdk_root" ]] || die "Set ANDROID_HOME or ANDROID_SDK_ROOT to the Android SDK directory."
export ANDROID_HOME="$sdk_root" ANDROID_SDK_ROOT="$sdk_root"
abi="$(detect_android_abi)"
case "$E2E_ANDROID_TARGET" in google_apis|google_apis_playstore) ;; *) die "E2E_ANDROID_TARGET must be google_apis or google_apis_playstore." ;; esac
avd="sail-$E2E_RUN_TOKEN-$slot"
image="system-images;android-${E2E_ANDROID_API};${E2E_ANDROID_TARGET};${abi}"
packages=()
[[ -f "$sdk_root/platform-tools/adb" ]] || packages+=("platform-tools")
[[ -f "$sdk_root/emulator/emulator" ]] || packages+=("emulator")
[[ -f "$sdk_root/platforms/android-${E2E_ANDROID_API}/android.jar" ]] || packages+=("platforms;android-${E2E_ANDROID_API}")
[[ -d "$sdk_root/build-tools/36.0.0" ]] || packages+=("build-tools;36.0.0")
[[ -f "$sdk_root/system-images/android-${E2E_ANDROID_API}/${E2E_ANDROID_TARGET}/${abi}/package.xml" ]] || packages+=("$image")
if (( ${#packages[@]} > 0 )); then
  require_cmd sdkmanager
  yes | sdkmanager --sdk_root="$sdk_root" --licenses >/dev/null 2>&1 || true
  sdkmanager --sdk_root="$sdk_root" "${packages[@]}" >/dev/null
fi
# Prefer tools from the configured SDK: PATH wrappers may set a shared AVD
# home. Pass the configured adb executable back to the emulator explicitly.
avdmanager_bin="$sdk_root/cmdline-tools/latest/bin/avdmanager"
emulator_bin="$sdk_root/emulator/emulator"
[[ -x "$avdmanager_bin" ]] || avdmanager_bin="$(command -v avdmanager)" || die 'Missing avdmanager.'
[[ -x "$emulator_bin" ]] || die 'Missing emulator in the configured SDK.'
mkdir -p "$ANDROID_AVD_HOME"
[[ ! -e "$ANDROID_AVD_HOME/$avd.ini" ]] || die 'AVD already exists.'
echo no | "$avdmanager_bin" create avd --name "$avd" --package "$image" --device pixel_6 >/dev/null
[[ -f "$ANDROID_AVD_HOME/$avd.ini" ]] || die 'AVD manager did not create an AVD in the private run directory.'
port="${E2E_EMULATOR_PORT:-5554}"
[[ "$port" =~ ^[0-9]+$ ]] || die "Invalid E2E_EMULATOR_PORT."
port=$((10#$port))
(( port >= 5554 && port <= 5682 && port % 2 == 0 )) || die "Emulator port must be even and between 5554 and 5682."
# Select a particular new emulator, never an unrelated device which connects
# while we are booting. Occupied/offline emulator slots are not reusable.
devices="$(run_with_timeout 5 adb devices)"
port_taken() { # also by a program that is no emulator (adb uses the next port)
  printf '%s\n' "$devices" | awk -v serial="emulator-$port" '$1==serial {found=1} END {exit !found}' ||
    ! node -e 'const s=require("net").createServer();s.on("error",()=>process.exit(1));s.listen(+process.argv[1],"127.0.0.1",()=>s.close())' "$((port + 1))"
}
while port_taken; do
  [[ -z "${E2E_EMULATOR_PORT:-}" ]] || die "Emulator port $port is already in use."
  port=$((port + 2))
  (( port <= 5682 )) || die "No free emulator port."
done
export E2E_ANDROID_SERIAL="emulator-$port" ANDROID_SERIAL="emulator-$port"
# The phones of one run share the camera picture.
[[ -f "$E2E_WORK_DIR/camera.png" ]] || node "$ROOT_DIR/e2e/camera-image.cjs" "$E2E_WORK_DIR/camera.png" || die 'Cannot create the camera picture.'
# Disable Vulkan: SwiftShader Vulkan can fail allocating color buffers on macOS.
# 6 GB of data are plenty; the default 10 GB need 12 GB of free disk for every phone.
opts=(-adb-path "$(command -v adb)" -memory 4096 -partition-size 6144 -avd "$avd" -port "$port" -no-snapshot -no-boot-anim -no-audio -gpu "${E2E_EMULATOR_GPU:-swiftshader_indirect}" -feature -Vulkan -camera-back "imagefile:$E2E_WORK_DIR/camera.png" -camera-front emulated)
[[ "${E2E_HEADLESS:-0}" != "1" ]] || opts+=(-no-window)
# On failure/signals stop only the process this invocation started. On success
# it stays alive for run-on-device.sh; cleanup.sh stops it.
cleanup_failed_start() { local status=$?; unlock; if (( status != 0 )); then stop_owned_process "$process"; fi; }
trap cleanup_failed_start EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# The console creates an auth token under HOME. Keep it private and writable
# without touching the invoking user's emulator state.
mkdir -p "$E2E_WORK_DIR/emulator-home"
start_owned_process "$process" "$E2E_ARTIFACTS_DIR/emulator-$slot.log" env HOME="$E2E_WORK_DIR/emulator-home" "$emulator_bin" "${opts[@]}"
wait_android_device "${E2E_DEVICE_WAIT_SECONDS:-120}" "$process" || die "Emulator exited or did not connect; see $E2E_ARTIFACTS_DIR/emulator-$slot.log."
printf '%s\n' "$slot" >"$E2E_WORK_DIR/$E2E_ANDROID_SERIAL.owner"
require_avd "$E2E_ANDROID_SERIAL"
unlock
wait_android_boot "${E2E_BOOT_WAIT_SECONDS:-240}" "$process" || die "Android emulator exited or did not finish booting; see $E2E_ARTIFACTS_DIR/emulator-$slot.log."
require_avd "$E2E_ANDROID_SERIAL"
# On a busy host a system dialog ("System UI isn't responding") covers the app.
adb -s "$E2E_ANDROID_SERIAL" shell settings put global hide_error_dialogs 1
# A fresh Google Play image updates Play services from the Play Store in the
# background; installing that update kills every app bound to it mid-journey.
# Disable the store right after boot, before it starts the download.
if adb -s "$E2E_ANDROID_SERIAL" shell pm path com.android.vending >/dev/null; then
  adb -s "$E2E_ANDROID_SERIAL" shell pm disable-user --user 0 com.android.vending >/dev/null
fi
printf '%s\n' "$E2E_ANDROID_SERIAL" >"$E2E_WORK_DIR/android-$slot.serial"
adb -s "$E2E_ANDROID_SERIAL" shell settings put global window_animation_scale 0 || true
adb -s "$E2E_ANDROID_SERIAL" shell settings put global transition_animation_scale 0 || true
adb -s "$E2E_ANDROID_SERIAL" shell settings put global animator_duration_scale 0 || true
log "Android ${E2E_ANDROID_API} emulator $E2E_ANDROID_SERIAL is ready."
