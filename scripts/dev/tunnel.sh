#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/../common.sh"

require_triggered_by_make
load_env_vars
check_env dev

if [ -z "${NGROK_AUTHTOKEN:-}" ]; then
    printf "${RED} ✗ NGROK_AUTHTOKEN is not set in .env. Copy it from https://dashboard.ngrok.com/get-started/your-authtoken.${RESET}\n" >&2
    exit 1
fi
if [ -z "$(docker compose -f compose.dev.yaml ps --status running --quiet reverse-proxy)" ]; then
    printf "${RED} ✗ The development server is not running. Run \`make start\` first.${RESET}\n" >&2
    exit 1
fi

# ngrok skips verifying the upstream certificate, which is issued for local.taigu.tw.
ngrok_args=(http https://reverse-proxy:443)
if [ -n "${NGROK_URL:-}" ]; then
    ngrok_args+=(--url "$NGROK_URL")
fi

printf "${BLUE}Open the Forwarding URL that ngrok shows on another device. Press Ctrl-C to stop.${RESET}\n"
docker compose -f compose.dev.yaml --profile tunnel run --rm --no-deps ngrok "${ngrok_args[@]}"
