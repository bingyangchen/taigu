#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/../common.sh"

require_triggered_by_make
load_env_vars
check_env dev

if [ -z "${TUNNEL_TOKEN:-}" ]; then
    printf "${RED} ✗ TUNNEL_TOKEN is not set in .env. Copy it from the tunnel's install command under Networking > Tunnels on https://dash.cloudflare.com.${RESET}\n" >&2
    exit 1
fi
if [[ ! "${TUNNEL_HOST:-}" =~ ^[a-z0-9.-]+$ ]]; then
    printf "${RED} ✗ Set TUNNEL_HOST in .env to the tunnel's published application hostname, without https://.${RESET}\n" >&2
    exit 1
fi
if [ -z "$(docker compose -f compose.dev.yaml ps --status running --quiet reverse-proxy)" ]; then
    printf "${RED} ✗ The development server is not running. Run \`make start\` first.${RESET}\n" >&2
    exit 1
fi
if [ "$(docker compose -f compose.dev.yaml exec -T api-server printenv TUNNEL_HOST || true)" != "$TUNNEL_HOST" ]; then
    printf "${RED} ✗ api-server was started with a different TUNNEL_HOST. Run \`make restart\` first.${RESET}\n" >&2
    exit 1
fi

docker compose -f compose.dev.yaml --progress quiet up -d cloudflared

is_ready=false
for _ in $(seq 1 20); do
    if [ -z "$(docker compose -f compose.dev.yaml ps --status running --quiet cloudflared)" ]; then
        docker compose -f compose.dev.yaml logs --no-log-prefix --tail 20 cloudflared >&2
        printf "${RED} ✗ cloudflared stopped before opening the tunnel.${RESET}\n" >&2
        exit 1
    fi

    # The cloudflared image has no shell or HTTP client, so another container reads /ready.
    if docker compose -f compose.dev.yaml exec -T reverse-proxy wget -qO /dev/null http://cloudflared:2000/ready 2> /dev/null; then
        is_ready=true
        break
    fi
    sleep 1
done
if [ "$is_ready" = false ]; then
    # Stop cloudflared, so it cannot open the tunnel later while the developer thinks it failed.
    docker compose -f compose.dev.yaml logs --no-log-prefix --tail 20 cloudflared >&2
    docker compose -f compose.dev.yaml --progress quiet rm --stop --force cloudflared
    printf "${RED} ✗ cloudflared did not open the tunnel in time, so it was stopped.${RESET}\n" >&2
    exit 1
fi

printf "${GREEN} ✔ Tunnel open at https://${TUNNEL_HOST}${RESET}\n"
printf "Run \`make stop-tunnel\` to close it; \`docker compose -f compose.dev.yaml logs -f cloudflared\` shows its log.\n"
