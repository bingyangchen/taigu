#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make
load_env_vars
check_env dev

compose=(docker compose -f compose.dev.yaml)
"${compose[@]}" --progress quiet rm --stop --force frontend-preview
"${compose[@]}" --progress quiet up -d --wait frontend
# nginx looks up the address of `frontend` only when it starts.
"${compose[@]}" --progress quiet restart reverse-proxy

print_in_color "$GREEN" " ✔ Back on the dev server"
printf "Clear the site data of https://local.taigu.tw in every browser that opened the preview, or its service worker keeps showing the last version\n"
