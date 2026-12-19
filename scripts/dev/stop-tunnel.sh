#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make
load_env_vars
check_env dev

docker compose -f compose.dev.yaml --progress quiet rm --stop --force cloudflared
print_in_color "$GREEN" " ✔ Tunnel closed"
