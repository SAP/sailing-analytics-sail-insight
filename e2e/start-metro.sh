#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=e2e/lib.sh
source "$(cd "$(dirname "$0")" && pwd)/lib.sh"
require_cmd curl

require_run
if [[ -f "$E2E_METRO_PID_FILE" ]]; then
  owns_pid "$(<"$E2E_METRO_PID_FILE")" "$E2E_WORK_DIR/metro.config.cjs" || die "Stale Metro PID."
  wait_http http://127.0.0.1:8081/status 5 || die "Owned Metro not healthy."
  exit 0
fi
# Fail for any listener, including a non-Metro service.
node -e 'const s=require("net").createServer();s.on("error",()=>process.exit(1));s.listen(8081,"127.0.0.1",()=>s.close())' || die 'Port 8081 already occupied.'
printf 'module.exports = require(%s)\n' "$(node -p 'JSON.stringify(process.argv[1])' "$ROOT_DIR/metro.config.js")" >"$E2E_WORK_DIR/metro.config.cjs"
log "Starting Metro with E2E_BACKEND_URL=$E2E_BACKEND_URL"
cd "$ROOT_DIR"
# Run the CLI directly so the recorded PID is Metro, not a Yarn parent.
nohup env E2E_BACKEND_URL="$E2E_BACKEND_URL" node node_modules/react-native/cli.js start --config "$E2E_WORK_DIR/metro.config.cjs" --host 127.0.0.1 --port 8081 --reset-cache >"$E2E_ARTIFACTS_DIR/metro.log" 2>&1 &
printf '%s\n' "$!" >"$E2E_METRO_PID_FILE"
if ! wait_http http://127.0.0.1:8081/status 120; then
  tail -n 200 "$E2E_ARTIFACTS_DIR/metro.log" >&2 || true
  die "Metro did not start."
fi

owns_pid "$(<"$E2E_METRO_PID_FILE")" "$E2E_WORK_DIR/metro.config.cjs" || die "Metro failed; not using any other process."
