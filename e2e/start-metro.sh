#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=e2e/lib.sh
source "$(cd "$(dirname "$0")" && pwd)/lib.sh"
require_cmd curl

require_run
if [[ -d "$E2E_WORK_DIR/process-metro" ]]; then
  owned_process_status metro || die 'Run-owned Metro supervisor has no live child.'
  wait_http http://127.0.0.1:8081/status 5 || die "Owned Metro not healthy."
  exit 0
fi
# Fail for any listener, including a non-Metro service.
node -e 'const s=require("net").createServer();s.on("error",()=>process.exit(1));s.listen(8081,"127.0.0.1",()=>s.close())' || die 'Port 8081 already occupied.'
log "Starting Metro with E2E_BACKEND_URL=$E2E_APP_BACKEND_URL"
cd "$ROOT_DIR"
# Supervise Metro directly rather than a Yarn parent. The E2E config keeps
# its transform cache in the run directory, so --reset-cache only clears that.
start_owned_process metro "$E2E_ARTIFACTS_DIR/metro.log" env E2E_BACKEND_URL="$E2E_APP_BACKEND_URL" node node_modules/react-native/cli.js start --config "$ROOT_DIR/e2e/metro-e2e.config.cjs" --host 127.0.0.1 --port 8081 --reset-cache
if ! wait_http http://127.0.0.1:8081/status 120; then
  tail -n 200 "$E2E_ARTIFACTS_DIR/metro.log" >&2 || true
  die "Metro did not start."
fi

owned_process_status metro || die 'Metro failed; not using any other process.'
# Bundle now, with the URL the app requests (DevServerHelper.kt): the first
# bundle can take longer than a journey waits for the app.
log 'Bundling the app'
curl -fsS --max-time 600 -o /dev/null "http://127.0.0.1:8081/index.bundle?platform=android&dev=true&lazy=true&minify=false&app=$E2E_APP_ID&modulesOnly=false&runModule=true&excludeSource=true&sourcePaths=url-server" ||
  die "The app does not bundle; see $E2E_ARTIFACTS_DIR/metro.log."
