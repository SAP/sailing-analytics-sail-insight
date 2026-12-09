#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=e2e/lib.sh
source "$(cd "$(dirname "$0")" && pwd)/lib.sh"
require_run
require_cmd docker
marker="$E2E_WORK_DIR/compose-started"
case "${1:-start}" in
  start)
    # The project must not exist, even if its containers are stopped.
    [[ ! -e "$marker" ]] || die "Run already started."
    # Docker prioritizes DOCKER_CONTEXT over DOCKER_HOST. Resolve explicitly
    # rather than approving a different destination than subsequent commands.
    [[ -z "${DOCKER_CONTEXT:-}" || -z "${DOCKER_HOST:-}" ]] || die 'Set at most one of DOCKER_CONTEXT or DOCKER_HOST.'
    if [[ -n "${DOCKER_HOST:-}" ]]; then
      endpoint="$DOCKER_HOST"
    else
      context="${DOCKER_CONTEXT:-$(docker context show)}"
      [[ -n "$context" ]] || die 'No active Docker context.'
      endpoint="$(docker context inspect --format '{{.Endpoints.docker.Host}}' -- "$context")"
    fi
    [[ "$endpoint" == unix:///* ]] || die 'A local Docker daemon is required.'
    printf '%s\n' "$endpoint" >"$E2E_WORK_DIR/docker.endpoint"
    run_docker compose version >/dev/null || die 'Docker Compose plugin required.'
    filter="label=com.docker.compose.project=$E2E_COMPOSE_PROJECT"
    for kind in container volume network; do
      args=(ls -q --filter "$filter")
      [[ "$kind" != container ]] || args+=(--all)
      members="$(run_docker "$kind" "${args[@]}")"
      [[ -z "$members" ]] || die "Compose project already exists: $kind"
    done
    node -e 'const s=require("net").createServer();s.on("error",()=>process.exit(1));s.listen(+process.env.E2E_BACKEND_PORT,"127.0.0.1",()=>s.close())' || die 'Backend port in use.'
    printf '%s\n' "$E2E_RUN_TOKEN" >"$marker"
    compose up -d
    compose ps -q sailing-analytics >"$E2E_BACKEND_OWNER_FILE"
    require_backend
    wait_http "$E2E_BACKEND_URL/gwt/status" "${E2E_BACKEND_WAIT_SECONDS:-240}" || die 'Backend did not become healthy.'
    node "$ROOT_DIR/e2e/provision-backend.cjs"
    ;;
  stop)
    [[ -f "$marker" ]] || exit 0
    [[ "$(<"$marker")" == "$E2E_RUN_TOKEN" ]] || die 'Wrong cleanup receipt.'
    # Verify all existing containers before asking Compose to remove our stack.
    ids="$(run_docker container ls -aq --filter "label=com.docker.compose.project=$E2E_COMPOSE_PROJECT")"
    for id in $ids; do
      [[ "$(run_docker inspect --format '{{index .Config.Labels "org.sail-insight.e2e.run"}}' "$id")" == "$E2E_RUN_TOKEN" ]] || die 'Foreign container in project.'
    done
    compose ps >"$E2E_ARTIFACTS_DIR/backend-compose-ps.txt" || true
    compose logs --no-color >"$E2E_ARTIFACTS_DIR/backend-compose.log" 2>&1 || true
    compose down -v
    rm -f "$marker" "$E2E_BACKEND_OWNER_FILE"
    ;;
  *) die "Usage: $0 start|stop" ;;
esac
