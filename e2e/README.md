# Android E2E

From the repository root:

| Command | What it exercises |
| --- | --- |
| `./e2e/android.sh flows FLOW...` | **While changing something:** only the given journeys. In a terminal the app stays open afterwards; press Enter to run them again after an edit. |
| `./e2e/android.sh AREA...` | **After a change:** the journeys of the areas it touches, `.maestro/<area>/`: `account`, `boats`, `competitors`, `course`, `events`, `joining`, `marks`, `races`, `registration`, `tracking`. Expected to pass. |
| `./e2e/android.sh` | All eight of them. |
| `./e2e/android.sh known-bugs-course` / `known-bugs-tracking` / `known-bugs-other` | One regression test per known bug. Each fails until its bug is fixed. |
| `./e2e/android.sh regatta` | A race of two phones: the organizer defines the course, a sailor without an account joins by the QR code on the organizer's screen, both track; both finish in the expected order on the server, and the app shows the result. |
| `node --test e2e/*.test.cjs` | Host checks only, after `corepack yarn install --immutable`. Not a substitute for either native run. |

Required: Node ≥20.19.4, Corepack, JDK 17 (`JAVA_HOME`), local Docker Compose, Android SDK 36 (NDK 27.1.12297006, CMake 3.22.1, build tools 36), `adb`, `sdkmanager`, `avdmanager`, `emulator`, virtualization and free ports 8081/8888. Use the standard local ADB server. Set `E2E_HEADLESS=1` for unattended runs. One run uses up to five 4 GiB emulators at the same time, the regatta one more; further areas follow on the same phones. CI runs every area in a job of its own, so an area should stay below ten minutes of tests: split it when it grows.

The E2E build alone opts into Metro with `-PsailE2E=true`; ordinary debug APKs retain their original packaging. The runner checks the new APK’s package before install and confirms it on the emulator before Maestro starts. Android E2E API calls use only the run's local backend (host port 8888, reached from the emulator as `10.0.2.2:8888`, not through `adb reverse`, so airplane mode cuts it as on a real device), with no login fallback; ordinary builds retain normal routing. Only Metro (8081) is tunnelled with `adb reverse`, in its own run-private transform cache. Docker commands, including cleanup, use the same local socket selected at startup. Each run creates a private AVD directory, a new Compose project (SAP Sailing Analytics, MongoDB, RabbitMQ), synthetic credentials and output under `e2e/artifacts/`. It grants event creation **only** on that fresh backend. Existing apps, devices, AVDs, Metro instances or backends cannot be substituted. Stop with Ctrl+C. Cleanup does not erase the results. After a hard kill, inspect the identified run directory and Docker project before manually removing leftovers.

### What the tests may expect

- Every workflow has a passing journey, except those listed under "Not covered". Journeys never expect a wrong result.
- A known bug gets its own test in `.maestro/known-bugs-*/` that expects the correct behaviour. Its failure is a result, not a reason to relax the test. Once the bug is fixed the test passes; move it to its area. Until then the CI jobs `known-bugs-*` are red; their JUnit results name the check at which each test failed.
- Typed mark positions drift by 0.001′ on `main`. Journeys therefore compare them to 0.01′ (18 m); `known-bugs-course/exact-typed-position.yaml` compares every digit after leaving the field, saving and reopening.
- Tapped quickly or while the map still moves, a N/S or W/E switch can jump back. That does not fail reliably, so it has no test; `marks/course-map.yaml` looks and taps again.
- Right after the phone is online again, a request sometimes gets no answer for a minute or more (opening or saving a course hangs). It does not fail reliably either and may be the emulator's; `races/offline-changes.yaml` saves again.
- The bug that the leaderboard misses a boat needs two boats, so it runs as a step of the regatta. Its failure is reported (in CI as an error annotation) without failing the regatta.

Not covered: opening an invitation link while the app is already running and shortening the link of INVITE COMPETITORS (both need the production Branch.io service; the journeys start the app with a link, and invite without a connection), sending the support e-mail (the mail app is opened), a password reset that the server accepts (it needs a confirmed e-mail address), the content of external web pages, and the hidden expert settings (15 taps on the version number; they switch the app to another server and turn on its diagnostics).

### Setup shared by the journeys

A journey tests its own steps, not its setup. The app stays logged in from one journey to the next (`subflows/login.yaml`), and events are created through the API (`subflows/create-event.yaml`); logging in and creating an event in the app have their own journeys. The phone's camera shows the QR code of an invitation (`camera-image.cjs`). Every area has an account of its own, created through the API. Journeys that register an account in the app belong to `account`, because the server accepts one registration a minute from the same address. A journey that needs a fresh phone runs `clearState`, one that needs an account without boats runs `subflows/no-boats.yaml`, and one that uses another identity clears it when it ends. So the order of the journeys does not matter.

### Artifacts

Results are in the run's directory under `e2e/artifacts/`. Treat them as sensitive: command traces, logs and automatic failure screenshots contain the run's credentials and invitation links. CI uploads only JUnit results, `takeScreenshot` images and the regatta's server result. JUnit failure messages are stored without links and the password. Do not add `takeScreenshot` where a password or a QR code is on screen (Event Overview until the event has ended, Bind with Tracker, the camera).

### Local ADB server ports

`E2E_ADB_SERVER_PORT=27247 ./e2e/android.sh` selects a local ADB
server port. The default is 5037; an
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

Implementation references: [Maestro 2.10.0 session routing](https://github.com/mobile-dev-inc/Maestro/blob/14a408335e17a090df1e26bdbeaf80d8122a8fd8/maestro-cli/src/main/java/maestro/cli/session/MaestroSessionManager.kt),
[direct-device discovery](https://github.com/mobile-dev-inc/Maestro/blob/14a408335e17a090df1e26bdbeaf80d8122a8fd8/maestro-client/src/main/java/maestro/device/DeviceService.kt),
and [Android emulator port pairs](https://developer.android.com/studio/run/emulator-commandline).
