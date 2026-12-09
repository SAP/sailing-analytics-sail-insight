#!/usr/bin/env bash
set -euo pipefail
# shellcheck source=e2e/lib.sh
source "$(cd "$(dirname "$0")" && pwd)/lib.sh"
case "${1:-}" in
  backend) require_backend ;;
  device) require_avd "${2:-}" ;;
  *) die 'Specify backend or device.' ;;
esac
