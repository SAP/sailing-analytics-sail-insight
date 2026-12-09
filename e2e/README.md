# Android E2E

From the repository root:

| Command | What it exercises |
| --- | --- |
| `./e2e/android.sh` | All 27 ordinary Maestro journeys on a new Android emulator. Starts with registration, empty events and boat validation. |
| `./e2e/android.sh regatta` | Separate two-emulator race: organizer creates the event, sailor joins anonymously, both track; verify both finished, winner on the SAP backend, and the in-app result. |
| `node --test e2e/*.test.cjs` | Host checks only, after `corepack yarn install --immutable`. Not a substitute for either native run. |

Required: Node ≥20.19.4, Corepack, JDK 17 (`JAVA_HOME`), local Docker Compose, Android SDK 36 (NDK 27.1.12297006, CMake 3.22.1, build tools 36), `adb`, `sdkmanager`, `avdmanager`, `emulator`, virtualization and free ports 8081/8888. Use the standard local ADB server. Set `E2E_HEADLESS=1` for unattended runs. CI runs both native commands in separate jobs. The two-device job needs resources for two 4 GiB emulators plus backend services.

The E2E build alone opts into Metro with `-PsailE2E=true`; ordinary debug APKs retain their original packaging. The runner checks the new APK’s package before install and confirms it on the emulator before Maestro starts. Android E2E API calls use only its loopback server, with no login fallback or HTTP redirects; ordinary builds retain normal routing. Docker commands, including cleanup, use the same local socket selected at startup. Each run creates a private AVD directory, a new Compose project (SAP Sailing Analytics, MongoDB, RabbitMQ), synthetic credentials and output under `e2e/artifacts/`. It grants event creation **only** on that fresh backend. Existing apps, devices, AVDs, Metro instances or backends cannot be substituted. Stop with Ctrl+C. Cleanup does not erase the results. After a hard kill, inspect the identified run directory and Docker project before manually removing leftovers.

The user-visible duplicate-event rejection remains in the ordinary journeys. Expert diagnostics and verification of the on-device log belong to the separate logging-checks branch. If installed, its explicit entry point may set `E2E_DIAGNOSTICS_TEST=1` and `E2E_FLOWS`; only then is the fixed `e2e/check-local-diagnostics.sh SERIAL APP_ID` run before cleanup.

All ordinary scenarios and assertions from QA are kept, including assertions for fixes maintained on separate product branches. A failure is a result, not a reason to skip a journey. Maestro JUnit, screenshots and command traces are under the run's artifact directory. Treat them as sensitive: they can include synthetic test credentials and invitation links.
