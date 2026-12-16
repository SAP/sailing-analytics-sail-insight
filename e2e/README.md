# Android E2E

From the repository root:

| Command | What it exercises |
| --- | --- |
| `./e2e/android.sh smoke` | Only the fixed login-validation flow on a new Android emulator. |
| `./e2e/android.sh` | All 26 ordinary Maestro journeys on a new Android emulator (`auth-login-offline` is parked on `test/android-e2e-pending` until its fix lands). Starts with registration, empty events and boat validation. |
| `./e2e/android.sh regatta` | Separate two-emulator race: organizer creates the event, sailor joins anonymously, both track; verify both finished, winner on the SAP backend, and the in-app result. |
| `node --test e2e/*.test.cjs` | Host checks only, after `corepack yarn install --immutable`. Not a substitute for either native run. |

Required: Node ≥20.19.4, Corepack, JDK 17 (`JAVA_HOME`), local Docker Compose, Android SDK 36 (NDK 27.1.12297006, CMake 3.22.1, build tools 36), `adb`, `sdkmanager`, `avdmanager`, `emulator`, virtualization and free ports 8081/8888. Use the standard local ADB server. Set `E2E_HEADLESS=1` for unattended runs. CI runs both native commands in separate jobs. The two-device job needs resources for two 4 GiB emulators plus backend services.

The E2E build alone opts into Metro with `-PsailE2E=true`; ordinary debug APKs retain their original packaging. The runner checks the new APK’s package before install and confirms it on the emulator before Maestro starts. Android E2E API calls use only the run's local backend (host port 8888, reached from the emulator as `10.0.2.2:8888`, not through `adb reverse`, so airplane mode cuts it as on a real device), with no login fallback or HTTP redirects; ordinary builds retain normal routing. Only Metro (8081) is tunnelled with `adb reverse`, in its own run-private transform cache. Docker commands, including cleanup, use the same local socket selected at startup. Each run creates a private AVD directory, a new Compose project (SAP Sailing Analytics, MongoDB, RabbitMQ), synthetic credentials and output under `e2e/artifacts/`. It grants event creation **only** on that fresh backend. Existing apps, devices, AVDs, Metro instances or backends cannot be substituted. Stop with Ctrl+C. Cleanup does not erase the results. After a hard kill, inspect the identified run directory and Docker project before manually removing leftovers.

The user-visible duplicate-event rejection remains in the ordinary journeys. Expert diagnostics and verification of the on-device log belong to the separate logging-checks branch. If installed, its explicit entry point may set `E2E_DIAGNOSTICS_TEST=1` and `E2E_FLOWS`; only then is the fixed `e2e/check-local-diagnostics.sh SERIAL APP_ID` run before cleanup.

All ordinary scenarios and assertions from QA are kept, including assertions for fixes maintained on separate product branches. A failure is a result, not a reason to skip a journey. Edge cases live in `.maestro/coordinate-validation/` and are not discovered by the base suite: the impossible-coordinate (91° N) rejection and the digit-exact typed position. Both are delivered by separate product branches; run them explicitly against such a build. The regatta checks in the app that the organizer's boat is ranked first and checks both boats and their ranks on the server. Whether the in-app list shows the other boat immediately after opening is an opt-in edge case (`E2E_REGATTA_EDGE_CASES=1 e2e/android.sh regatta`, `.maestro/regatta-edge/`). Its failure is logged and does not fail the regatta. The base journeys only check what the app on `main` does, the way users do it. Further opt-in checks live in `.maestro/advanced/` (for example pinging a mark before the first GPS fix). Stricter checks for fixes that are not merged yet are kept on the local branch `test/android-e2e-pending` and are added after those fixes land. The base journeys check what a user sees: a typed mark position may read 0.001′ (about 2 m) lower after the map re-centres, any other difference fails. Maestro JUnit, screenshots and command traces are under the run's artifact directory. Treat them as sensitive: they can include synthetic test credentials and invitation links.

### Local ADB server ports

`E2E_ADB_SERVER_PORT=27247 ./e2e/android.sh` selects a local ADB
server port (also works with `regatta` and `./e2e/logging-diagnostics.sh`
when the diagnostics-check branch is applied). The default is 5037; an
existing `ANDROID_ADB_SERVER_PORT` is used when no E2E override is set.
The selected value is validated and exported for all ADB commands and emulator
launches. Remote hosts and custom sockets remain forbidden.

This is not `E2E_EMULATOR_PORT`, which chooses the emulator's console port.
Maestro 2.10.0 does not honor the ADB server environment variable in discovery.
For a non-default server, the runner uses Maestro's existing direct-device
connection: `--platform android --host 127.0.0.1 --port <owned-console-port+1>`.
No `--device emulator-N` is passed on that path: Maestro identifies a direct
connection by its TCP address instead of the ADB server serial. It derives this
endpoint only after verifying the run's emulator receipt, live process and AVD
name. It never uses the server port as a direct-device port or falls back to
another device. Maestro and the shell therefore reach the same emulator by
different supported paths; no Maestro fork, proxy or global server restart is
required. If the device requires ADB authentication, supply a private
`E2E_MAESTRO_HOME` with `.android/adbkey` for the selected local ADB server.
Do not put the key in artifacts. The default-server path is unchanged.

The launcher checks the local ADB server before building without selecting a
listed device. No `ps` access is needed. Each emulator and Metro process has a
supervisor in the private run directory, which can stop only the child it
launched. No saved PID is used to send a signal. Before device mutation the
runner requires the private AVD receipt, a live supervisor, and the exact
run-specific AVD name from the selected emulator's read-only boot property. A failed startup can
still stop its own child without contacting or stopping a foreign device.
Keep the Nono/session policy enabled. It must permit the chosen local ADB
server and owned emulator's console/adbd ports.

Implementation references: [Maestro 2.10.0 session routing](https://github.com/mobile-dev-inc/Maestro/blob/14a408335e17a090df1e26bdbeaf80d8122a8fd8/maestro-cli/src/main/java/maestro/cli/session/MaestroSessionManager.kt),
[direct-device discovery](https://github.com/mobile-dev-inc/Maestro/blob/14a408335e17a090df1e26bdbeaf80d8122a8fd8/maestro-client/src/main/java/maestro/device/DeviceService.kt),
and [Android emulator port pairs](https://developer.android.com/studio/run/emulator-commandline).
